"""Parity of the fluid chart, care plans, handover, acknowledgements and the worklist."""

import os
import uuid
from datetime import datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import scenario
from tests.harness import differences
from tests.ipd_util import Ipd, World, add, medicine, run_sql, statuses
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)


def run(client, engine) -> list:
    w = World(engine)
    w.names[w.tag] = "<tag>"
    call = Ipd(client, w)
    a = w.ward("A", beds=6)
    n = w.ward("N", branch=w.north)
    meera = w.patient("Meera", allergies=("Penicillin", "", "Latex"))
    kiran = w.patient("Kiran")
    admission = w.admission(meera, a["beds"][0], a)
    second = w.admission(kiran, a["beds"][1], a, days_ago=0)
    third = w.admission(w.patient("Tara"), a["beds"][2], a)
    closed = w.admission(w.patient("Omar"), a["beds"][3], a, status="Discharged")
    away = w.admission(w.patient("Noor"), n["beds"][0], n, branch=w.north)
    w.user("nurse", "Nurse", "Nina", "Nurse")
    w.user("nurse2", "Nurse", "Sara", "Sister")
    w.user("reader", "Reader", "Rita", "Read", slugs=["tenant:ipd.admission:read"])
    w.user("nobody", "Nobody", "No", "One", slugs=["tenant:ipd.diet:order"])
    w.user("local", "Local", "Lata", "Local")
    local = {**scenario.headers(w.clinic, "local"), "x-active-branch-id": w.branch}
    foreign = scenario.headers(w.clinic, subdomain="nowhere")
    missing = str(uuid.uuid4())
    now = datetime.utcnow().replace(microsecond=0)

    def at(**ago) -> str:
        return (datetime.utcnow() - timedelta(**ago)).strftime("%Y-%m-%dT%H:%M:%S.000Z")

    def draft(use="ipd_handover"):
        return add(engine, "ipd_ai_drafts", tenantId=w.tenant, branchId=w.branch,
                   admissionId=admission, patientId=meera, useCase=use, status="Draft",
                   transcript="t", result={}, createdByUserId=w.director)

    # -- intake and output
    path = f"/admissions/{admission}/intake-output"
    entry = {"kind": "Intake", "type": "Oral", "amountMl": 200}
    call("io empty", "GET", path)
    call("io forbidden", "GET", path, who="nobody")
    call("io foreign", "GET", path, who=foreign)
    call("io bad id", "GET", "/admissions/abc/intake-output")
    call("io unknown", "GET", f"/admissions/{missing}/intake-output")
    call("io record forbidden", "POST", path, who="reader", json=entry)
    call("io empty body", "POST", path, json={})
    call("io bad body", "POST", path, json={
        "kind": "In", "type": "Water", "amountMl": 2.5, "recordedAt": "soon", "note": "x" * 201,
        "extra": 1})
    call("io too much", "POST", path, json={**entry, "amountMl": 6000})
    call("io too little", "POST", path, json={**entry, "amountMl": "0"})
    call("io bad id", "POST", "/admissions/abc/intake-output", json=entry)
    call("io bad id and body", "POST", "/admissions/abc/intake-output", json={})
    call("io unknown post", "POST", f"/admissions/{missing}/intake-output", json=entry)
    call("io closed", "POST", f"/admissions/{closed}/intake-output", json=entry)
    call("io wrong type", "POST", path, json={**entry, "type": "Urine"})
    call("io wrong output", "POST", path, json={**entry, "kind": "Output"})
    call("io future", "POST", path, json={**entry, "recordedAt": at(hours=-1)})
    call("io too old", "POST", path, json={**entry, "recordedAt": at(hours=13)})
    call("io intake", "POST", path, who="nurse", json={**entry, "note": " sips "})
    call("io output", "POST", path, json={
        "kind": "Output", "type": "Urine", "amountMl": "350", "recordedAt": at(hours=9),
        "note": "  "})
    call("io other", "POST", path, json={**entry, "type": "Other", "recordedAt": at(hours=2)})
    for hours in (30, 100):
        add(engine, "ipd_intake_output", tenantId=w.tenant, branchId=w.branch,
            admissionId=admission, patientId=meera, kind="Intake", type="IV fluid",
            amountMl=hours, recordedAt=now - timedelta(hours=hours),
            recordedByUserId=w.director)
    call("io chart", "GET", path, who="reader")
    call("io other branch", "GET", f"/admissions/{away}/intake-output", who=local)
    call("io closed chart", "GET", f"/admissions/{closed}/intake-output")

    # -- care plans
    path = f"/admissions/{admission}/care-plans"
    plan = {"problem": "Falls risk", "goal": "No falls", "interventions": "Rails up"}
    call("plans empty", "GET", path)
    call("plans forbidden", "GET", path, who="nobody")
    call("plans bad id", "GET", "/admissions/abc/care-plans")
    call("plan forbidden", "POST", path, who="reader", json=plan)
    call("plan empty body", "POST", path, json={})
    call("plan bad body", "POST", path, json={
        "problem": "x", "goal": "y" * 301, "interventions": 4, "reviewDue": "tomorrow",
        "extra": 1})
    call("plan impossible date", "POST", path, json={**plan, "reviewDue": "2026-02-30"})
    call("plan bad id and body", "POST", "/admissions/abc/care-plans", json={})
    call("plan closed", "POST", f"/admissions/{closed}/care-plans", json=plan)
    first = call("plan", "POST", path, who="nurse",
                 json={**plan, "problem": "  Falls risk  ", "reviewDue": "2020-01-01"})["data"]
    other = call("plan two", "POST", path, json={**plan, "reviewDue": None})["data"]
    one = f"/care-plans/{first['id']}"
    call("edit forbidden", "PATCH", one, who="reader", json={})
    call("edit bad id", "PATCH", "/care-plans/abc", json={})
    call("edit bad id and body", "PATCH", "/care-plans/abc", json={"goal": "x"})
    call("edit unknown", "PATCH", f"/care-plans/{missing}", json={})
    call("edit bad body", "PATCH", one, json={"problem": "x", "status": "Resolved"})
    call("edit nothing", "PATCH", one, json={})
    call("edit null problem", "PATCH", one, json={"problem": None})
    call("edit", "PATCH", one, json={"goal": " Walks safely ", "reviewDue": "2099-01-01"})
    call("edit clear date", "PATCH", one, json={"reviewDue": None})
    call("resolve forbidden", "POST", f"{one}/resolve", who="reader", json={})
    call("resolve bad body", "POST", f"{one}/resolve", json={"resolutionNote": "x" * 301})
    call("resolve unknown", "POST", f"/care-plans/{missing}/resolve", json={})
    call("resolve", "POST", f"{one}/resolve", json={"resolutionNote": " done "})
    call("resolve again", "POST", f"{one}/resolve", json={})
    call("edit resolved", "PATCH", one, json={"goal": "again"})
    call("plans", "GET", path, who="reader")

    # -- notes and frequency
    def note(name, priority="High", nurse=None):
        made = add(engine, "ipd_nursing_notes", tenantId=w.tenant, branchId=w.branch,
                   admissionId=admission, patientId=meera,
                   nurseUserId=nurse or w.clinic["users"]["nurse"], category="Alert",
                   priority=priority, note=name, recordedAt=now)
        return w.alias(made, name)

    urgent, low, waiting = note("urgent"), note("low", "Normal"), note("waiting")
    call("ack note forbidden", "POST", f"/nursing-notes/{urgent}/acknowledge", who="reader")
    call("ack note bad id", "POST", "/nursing-notes/abc/acknowledge")
    call("ack note unknown", "POST", f"/nursing-notes/{missing}/acknowledge")
    call("ack note normal", "POST", f"/nursing-notes/{low}/acknowledge")
    call("ack note own", "POST", f"/nursing-notes/{urgent}/acknowledge", who="nurse")
    call("ack note", "POST", f"/nursing-notes/{urgent}/acknowledge", who="nurse2")
    call("ack note again", "POST", f"/nursing-notes/{urgent}/acknowledge", who="nurse2")

    frequency = f"/admissions/{admission}/vitals-frequency"
    call("frequency forbidden", "PATCH", frequency, who="reader", json={"everyMinutes": 60})
    call("frequency missing", "PATCH", frequency, json={})
    call("frequency low", "PATCH", frequency, json={"everyMinutes": 5})
    call("frequency high", "PATCH", frequency, json={"everyMinutes": "2000"})
    call("frequency wrong", "PATCH", frequency, json={"everyMinutes": "often", "x": 1})
    call("frequency bad id and body", "PATCH", "/admissions/abc/vitals-frequency", json={})
    call("frequency bad id", "PATCH", "/admissions/abc/vitals-frequency",
         json={"everyMinutes": None})
    call("frequency closed", "PATCH", f"/admissions/{closed}/vitals-frequency",
         json={"everyMinutes": 60})
    call("frequency", "PATCH", frequency, who="nurse", json={"everyMinutes": "30"})
    call("frequency cleared", "PATCH", f"/admissions/{third}/vitals-frequency",
         json={"everyMinutes": None})

    # -- handover: draft first, with a chart to read from
    path = f"/admissions/{admission}/handovers"
    call("draft bare", "GET", f"/admissions/{second}/handovers/draft")
    add(engine, "ipd_vital_records", tenantId=w.tenant, branchId=w.branch, admissionId=admission,
        patientId=meera, recordedByUserId=w.director, recordedAt=now - timedelta(minutes=50),
        systolic=88, diastolic=60, pulse=120, temperature="101.0", spo2=93, newsScore=7,
        newsBand="High", onOxygen=False)
    add(engine, "ipd_vital_records", tenantId=w.tenant, branchId=w.branch, admissionId=third,
        patientId=run_sql(engine, 'SELECT "patientId" FROM ipd_admissions WHERE id = :i',
                          i=third)[0][0],
        recordedByUserId=w.director, recordedAt=now - timedelta(hours=1), painScore=1,
        newsScore=0, newsBand="Low", onOxygen=False)
    order = add(engine, "ipd_orders", tenantId=w.tenant, branchId=w.branch,
                admissionId=admission, patientId=meera, orderType="Medication",
                status="Active", priority="Routine", orderedByUserId=w.doctor, orderedAt=now, startAt=now)
    add(engine, "ipd_order_medications", tenantId=w.tenant, orderId=order,
        medicineName="Amoxicillin",
        medicineId=medicine(engine, w.tenant, "Amoxicillin"), doseAmount=500, doseUnit="mg", frequency="BD", route="Oral")
    for offset in (-2, -1, 0.5, 5):
        add(engine, "ipd_medication_administrations", tenantId=w.tenant, branchId=w.branch,
            admissionId=admission, patientId=meera, medicationName="x", route="IV",
            scheduledAt=now + timedelta(hours=offset), createdByUserId=w.director)
    add(engine, "ipd_isolation_precautions", tenantId=w.tenant, branchId=w.branch,
        admissionId=admission, patientId=meera, precaution="Contact", reason="MRSA",
        startedAt=now, startedByUserId=w.doctor)
    call("draft forbidden", "GET", f"{path}/draft", who="reader")
    call("draft bad id", "GET", "/admissions/abc/handovers/draft")
    call("draft", "GET", f"{path}/draft", who="nurse")
    call("handovers empty", "GET", path)
    body = {"situation": "Stable overnight"}
    call("handover forbidden", "POST", path, who="reader", json=body)
    call("handover empty body", "POST", path, json={})
    call("handover bad body", "POST", path, json={
        "situation": "x", "background": 1, "assessment": "a" * 3001, "aiDraftId": "1", "z": 1})
    call("handover bad id and body", "POST", "/admissions/abc/handovers", json={})
    call("handover closed", "POST", f"/admissions/{closed}/handovers", json=body)
    call("handover wrong draft", "POST", path,
         json={**body, "aiDraftId": draft("ipd_nursing_note")})
    made = call("handover", "POST", path, who="nurse", json={
        "situation": "  Feverish  ", "background": " ", "assessment": "Watch",
        "aiDraftId": w.alias(draft(), "draft")})["data"]
    call("handover second", "POST", f"/admissions/{second}/handovers", who="nurse", json=body)
    ack = f"/handovers/{made['id']}/acknowledge"
    call("ack forbidden", "POST", ack, who="reader")
    call("ack bad id", "POST", "/handovers/abc/acknowledge")
    call("ack unknown", "POST", f"/handovers/{missing}/acknowledge")
    call("ack own", "POST", ack, who="nurse")
    call("ack", "POST", ack, who="nurse2")
    call("ack again", "POST", ack, who="nurse2")
    call("handovers", "GET", path, who="reader")

    call("worklist forbidden", "GET", "/nursing/worklist", who="nobody")
    call("worklist foreign", "GET", "/nursing/worklist", who=foreign)
    call("worklist", "GET", "/nursing/worklist", who="reader")
    call("worklist my branch", "GET", "/nursing/worklist", who=local)
    assert waiting and other

    call.log.append(("tables", 0, call._clean([
        run_sql(engine, 'SELECT "vitalsEveryMinutes" FROM ipd_admissions WHERE "tenantId" = :t'
                ' ORDER BY "vitalsEveryMinutes"', t=w.tenant),
        run_sql(engine, 'SELECT problem, goal, status, "reviewDue"::text, "resolutionNote"'
                ' FROM ipd_care_plans WHERE "tenantId" = :t'
                ' ORDER BY status', t=w.tenant),
        run_sql(engine, 'SELECT shift, "entryMode", background, "acknowledgedByUserId"::text'
                ' FROM ipd_handovers WHERE "tenantId" = :t ORDER BY "handedOverAt"', t=w.tenant),
    ])))
    call.journal()
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return statuses(run(TestClient(app, raise_server_exceptions=False), app.state.engine))


def test_nursing(results):
    for step in ("io chart", "plans", "handovers", "worklist", "draft", "edit", "frequency"):
        assert results[step][0] == 200, (step, results[step])
    for step in ("io intake", "plan", "resolve", "handover", "ack", "ack note"):
        assert results[step][0] == 201, (step, results[step])
    assert len(results["worklist"][1]["data"]) == 3


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report

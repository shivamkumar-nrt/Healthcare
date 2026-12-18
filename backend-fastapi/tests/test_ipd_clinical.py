"""Parity of vitals, the medication chart and nursing notes."""

import os
import uuid
from datetime import datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import scenario
from tests.harness import differences
from tests.ipd_util import Ipd, World, add, run_sql, statuses
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)


def run(client, engine) -> list:
    w = World(engine)
    w.names[w.tag] = "<tag>"
    call = Ipd(client, w)
    a = w.ward("A", beds=4)
    n = w.ward("N", branch=w.north)
    meera = w.patient("Meera")
    kiran = w.patient("Kiran")
    admission = w.admission(meera, a["beds"][0], a)
    closed = w.admission(kiran, a["beds"][1], a, status="Discharged")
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

    def draft(use="ipd_nursing_note", status="Draft", of=admission):
        return add(engine, "ipd_ai_drafts", tenantId=w.tenant, branchId=w.branch, admissionId=of,
                   patientId=meera, useCase=use, status=status, transcript="t", result={},
                   createdByUserId=w.director,
                   **({} if status == "Draft" else {"resolvedByUserId": w.director, "resolvedAt": now}))

    # -- vitals
    path = f"/admissions/{admission}/vitals"
    call("vitals empty", "GET", "/vitals")
    call("vitals forbidden", "GET", "/vitals", who="nobody")
    call("vitals foreign", "GET", "/vitals", who=foreign)
    call("vitals bad admission", "GET", "/vitals?admissionId=abc")
    call("vitals blank admission", "GET", "/vitals?admissionId=")
    call("record forbidden", "POST", path, who="reader", json={"pulse": 70})
    call("record foreign", "POST", path, who=foreign, json={"pulse": 70})
    call("record bad id", "POST", "/admissions/abc/vitals", json={"pulse": 70})
    call("record bad id and body", "POST", "/admissions/abc/vitals", json={"pulse": 7})
    call("record unknown", "POST", f"/admissions/{missing}/vitals", json={"pulse": 70})
    call("record closed", "POST", f"/admissions/{closed}/vitals", json={"pulse": 70})
    call("record nothing", "POST", path, json={})
    call("record only notes", "POST", path, json={"notes": "asleep", "painScore": None})
    call("record half bp", "POST", path, json={"systolic": 120})
    call("record inverted bp", "POST", path, json={"systolic": 80, "diastolic": 90})
    call("record low", "POST", path, json={
        "systolic": 10, "diastolic": 10, "pulse": 10, "temperature": 70, "spo2": -1,
        "respiratoryRate": -1, "painScore": -1, "weightKg": -1, "bloodSugar": -1,
        "oxygenFlowLpm": -1})
    call("record high", "POST", path, json={
        "systolic": 400, "diastolic": 300, "pulse": 300, "temperature": 120, "spo2": 101,
        "respiratoryRate": 90, "painScore": 11, "weightKg": 500, "bloodSugar": 1000,
        "oxygenFlowLpm": 70})
    call("record wrong types", "POST", path, json={
        "systolic": "abc", "diastolic": 80.5, "pulse": [1], "temperature": 98.45, "spo2": {},
        "notes": 5, "consciousness": "Asleep", "onOxygen": "yes", "glucoseType": "x",
        "extra": 1})
    call("record long notes", "POST", path, json={"pulse": 70, "notes": "x" * 1001})
    call("record null temperature", "POST", path, json={"pulse": 70, "temperature": None})
    call("record null flow", "POST", path,
         json={"pulse": 70, "onOxygen": True, "oxygenFlowLpm": None})
    call("record consciousness only", "POST", path, json={"consciousness": "Voice"})
    call("record full", "POST", path, who="nurse", json={
        "systolic": "85", "diastolic": 50, "pulse": "135", "temperature": "102.3", "spo2": 90,
        "respiratoryRate": 26, "painScore": "", "weightKg": 72.5, "bloodSugar": 110,
        "glucoseType": "Fasting", "notes": "pale", "consciousness": "Confusion",
        "onOxygen": True, "oxygenFlowLpm": 2})
    call("record normal", "POST", path, who="nurse", json={
        "systolic": 120, "diastolic": 80, "pulse": 76, "temperature": 98, "spo2": 98,
        "respiratoryRate": 16, "consciousness": "Alert", "onOxygen": False,
        "oxygenFlowLpm": 3, "glucoseType": "Random"})
    call("record one red", "POST", path, json={"pulse": 40, "onOxygen": None})
    call("record medium", "POST", path, json={"respiratoryRate": 22, "temperature": 100.4,
                                              "spo2": 92, "pulse": 111})
    call("record away", "POST", f"/admissions/{away}/vitals", json={"pulse": 70})
    call("record hidden branch", "POST", f"/admissions/{away}/vitals", who=local,
         json={"pulse": 70})
    call("vitals all", "GET", "/vitals", who="reader")
    call("vitals of admission", "GET", f"/vitals?admissionId={admission}&limit=2")
    call("vitals odd limit", "GET", "/vitals?limit=abc")
    call("vitals zero limit", "GET", "/vitals?limit=0")
    call("vitals my branch", "GET", "/vitals", who=local)
    call("vitals unknown admission", "GET", f"/vitals?admissionId={missing}")

    # -- medications
    def dose(name, hours=0, of=admission, patient=meera, branch=None, **values):
        made = add(engine, "ipd_medication_administrations", tenantId=w.tenant,
                   branchId=branch or w.branch, admissionId=of, patientId=patient,
                   medicationName=name, route="IV", scheduledAt=now + timedelta(hours=hours),
                   createdByUserId=w.director, **values)
        return w.alias(made, name)

    plain = dose("plain", doseAmount=500, doseUnit="mg", notes="before food")
    held = dose("held", -1, doseAmount=0.5, doseUnit="ml")
    other = dose("other", -2, doseAmount=2)
    later = dose("later", 5)
    prn = dose("prn", 6, isPrn=True)
    alert = dose("alert", -3, isHighAlert=True)
    done = dose("done", -4, status="Administered", administeredByUserId=w.doctor,
                administeredAt=now)
    dose("far", 30)
    dose("cancelled", -5, status="Cancelled")
    old = dose("closed dose", 1, of=closed, patient=kiran, isHighAlert=True)
    dose("north", 2, of=away, patient=w.names and run_sql(
        engine, 'SELECT "patientId" FROM ipd_admissions WHERE id = :i', i=away)[0][0],
        branch=w.north)

    def give(step, item, body, who="nurse"):
        call(step, "PATCH", f"/medications/{item}/administer", who=who, json=body)

    call("mar ward", "GET", "/medications")
    call("mar forbidden", "GET", "/medications", who="nobody")
    call("mar of admission", "GET", f"/medications?admissionId={admission}")
    call("mar pending", "GET", "/medications?status=Pending&limit=3")
    call("mar cancelled", "GET", "/medications?status=Cancelled")
    call("mar blank status", "GET", "/medications?status=&limit=")
    call("mar unknown status", "GET", "/medications?status=Gone")
    call("mar bad admission", "GET", "/medications?admissionId=abc")
    call("mar my branch", "GET", "/medications", who=local)

    give("give forbidden", plain, {"status": "Administered"}, who="reader")
    give("give bad id", "abc", {"status": "Administered"})
    give("give bad id and body", "abc", {})
    give("give bad body", plain, {"status": "Done", "notes": "x" * 501, "reasonCode": "no"})
    give("give extra", plain, {"status": "Administered", "extra": 1})
    give("give unknown", missing, {"status": "Administered"})
    give("give closed", old, {"status": "Administered"})
    give("give no reason", plain, {"status": "Held", "reasonCode": None})
    give("give other blank", plain, {"status": "Held", "reasonCode": "OTHER", "notes": "  "})
    give("give early", later, {"status": "Administered"})
    give("give done", done, {"status": "Administered"})
    give("give unchecked", alert, {"status": "Administered"})
    give("give plain", plain, {"status": "Administered", "notes": " ", "reasonCode": "NPO"})
    give("give again", plain, {"status": "Administered"})
    give("give held", held, {"status": "Held", "reasonCode": "OTHER", "notes": " npo "})
    give("give refused", other, {"status": "Refused", "reasonCode": "PATIENT_REFUSED"})
    give("give prn early", prn, {"status": "Administered", "notes": None})
    give("give later held", later, {"status": "Missed", "reasonCode": "PATIENT_AWAY"})

    def check(step, item, who="nurse"):
        call(step, "POST", f"/medications/{item}/second-check", who=who)

    check("check forbidden", alert, who="reader")
    check("check bad id", "abc")
    check("check unknown", missing)
    check("check closed", old)
    check("check ordinary", done)
    check("check", alert)
    check("check again", alert, who="nurse2")
    give("give by checker", alert, {"status": "Administered"})
    give("give checked", alert, {"status": "Administered"}, who="nurse2")
    check("check given", alert)
    call("mar after", "GET", f"/medications?admissionId={admission}", who="reader")

    # -- nursing notes
    path = f"/admissions/{admission}/nursing-notes"
    note = {"category": "Assessment", "note": "Comfortable"}
    call("notes empty", "GET", "/nursing-notes")
    call("notes forbidden", "GET", "/nursing-notes", who="nobody")
    call("notes bad admission", "GET", "/nursing-notes?admissionId=abc")
    call("note forbidden", "POST", path, who="reader", json=note)
    call("note empty body", "POST", path, json={})
    call("note bad body", "POST", path, json={
        "category": "x", "priority": "Low", "note": "x" * 2001, "aiDraftId": "1", "extra": 1})
    call("note bad id", "POST", "/admissions/abc/nursing-notes", json=note)
    call("note bad id and body", "POST", "/admissions/abc/nursing-notes", json={})
    call("note unknown", "POST", f"/admissions/{missing}/nursing-notes", json=note)
    call("note closed", "POST", f"/admissions/{closed}/nursing-notes", json=note)
    call("note", "POST", path, who="nurse", json=note)
    call("note high", "POST", path, json={"category": "Alert", "priority": "High", "note": ""})
    good = w.alias(draft(), "draft")
    call("note dictated", "POST", path, json={**note, "aiDraftId": good})
    call("note dictated again", "POST", path, json={**note, "aiDraftId": good})
    call("note unknown draft", "POST", path, json={**note, "aiDraftId": missing})
    call("note wrong draft", "POST", path, json={**note, "aiDraftId": draft("ipd_round_note")})
    call("note discarded draft", "POST", path,
         json={**note, "aiDraftId": draft(status="Discarded")})
    run_sql(engine, 'UPDATE ipd_nursing_notes SET "acknowledgedByUserId" = :u,'
            ' "acknowledgedAt" = :at WHERE "tenantId" = :t AND priority = \'High\'',
            u=w.doctor, at=now, t=w.tenant)
    call("notes all", "GET", "/nursing-notes", who="reader")
    call("notes of admission", "GET", f"/nursing-notes?admissionId={admission}&limit=2")
    call("notes my branch", "GET", "/nursing-notes", who=local)

    call.log.append(("tables", 0, call._clean([
        run_sql(engine, 'SELECT "medicationName", status, "reasonCode", notes,'
                ' "secondCheckedByUserId" IS NOT NULL FROM ipd_medication_administrations'
                ' WHERE "tenantId" = :t ORDER BY "medicationName"', t=w.tenant),
        run_sql(engine, 'SELECT "entryMode", "aiDraftId" IS NOT NULL, priority'
                ' FROM ipd_nursing_notes WHERE "tenantId" = :t ORDER BY "recordedAt"', t=w.tenant),
        run_sql(engine, 'SELECT "useCase", status, "resolvedByUserId"::text FROM ipd_ai_drafts'
                ' WHERE "tenantId" = :t ORDER BY "useCase", status', t=w.tenant),
    ])))
    call.journal()
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return statuses(run(TestClient(app, raise_server_exceptions=False), app.state.engine))


def test_clinical(results):
    for step in ("vitals all", "vitals of admission", "mar ward", "mar of admission", "notes all",
                 "give plain", "give checked"):
        assert results[step][0] == 200, (step, results[step])
    for step in ("record full", "record normal", "check", "note", "note dictated"):
        assert results[step][0] == 201, (step, results[step])
    assert results["vitals all"][1]["data"]
    assert results["mar ward"][1]["data"]
    assert results["notes all"][1]["data"]


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report

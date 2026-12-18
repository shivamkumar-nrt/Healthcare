"""Parity of cross consultation."""

import os
import time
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
    admission = w.admission(meera, a["beds"][0], a)
    second = w.admission(w.patient("Kiran"), a["beds"][1], a)
    closed = w.admission(w.patient("Omar"), a["beds"][2], a, status="Discharged")
    away = w.admission(w.patient("Noor"), n["beds"][0], n, branch=w.north)
    cardio = w.alias(add(engine, "departments", tenantId=w.tenant, name="Cardiology",
                         code="C" + w.tag), "cardio")
    renal = w.alias(add(engine, "departments", tenantId=w.tenant, name="Renal",
                        code="R" + w.tag), "renal")
    run_sql(engine, 'UPDATE user_profiles SET "departmentId" = :d WHERE "userId" = :u',
            d=cardio, u=w.doctor2)
    w.user("nurse", "Nurse", "Nina", "Nurse")
    w.user("reader", "Reader", "Rita", "Read", slugs=["tenant:ipd.admission:read"])
    w.user("asker", "Asker", "Ari", "Asks", slugs=["tenant:ipd.consult:request"])
    w.user("nobody", "Nobody", "No", "One", slugs=["tenant:ipd.diet:order"])
    w.user("local", "Local", "Lata", "Local")
    north = {**scenario.headers(w.clinic, "director"), "x-active-branch-id": w.north}
    foreign = scenario.headers(w.clinic, subdomain="nowhere")
    missing = str(uuid.uuid4())

    path = f"/admissions/{admission}/consults"
    ask = {"doctorId": w.doctor2, "urgency": "Urgent", "reason": "  Please advise on AF  "}
    call("list empty", "GET", path)
    call("queue empty", "GET", "/consults")
    call("list forbidden", "GET", path, who="nobody")
    call("queue forbidden", "GET", "/consults", who="nobody")
    call("queue foreign", "GET", "/consults", who=foreign)
    call("list bad id", "GET", "/admissions/abc/consults")
    call("list unknown", "GET", f"/admissions/{missing}/consults")
    call("list other branch", "GET", f"/admissions/{away}/consults", who="local")
    call("queue bad", "GET", "/consults?scope=x&status=y&branchId=z&extra=1")
    call("queue other branch", "GET", f"/consults?branchId={w.north}", who="local")
    call("raise forbidden", "POST", path, who="reader", json=ask)
    call("raise empty", "POST", path, json={})
    call("raise bad", "POST", path, json={
        "departmentId": "1", "doctorId": 2, "urgency": "Now", "reason": "abc", "extra": 1})
    call("raise bad id", "POST", "/admissions/abc/consults", json=ask)
    call("raise bad id and body", "POST", "/admissions/abc/consults", json={})
    call("raise unknown", "POST", f"/admissions/{missing}/consults", json=ask)
    call("raise closed", "POST", f"/admissions/{closed}/consults", json=ask)
    call("raise nobody asked", "POST", path,
         json={"urgency": "Routine", "reason": "Please see", "doctorId": None})
    call("raise self", "POST", path, who="doctor", json={**ask, "doctorId": w.doctor})
    call("raise blank", "POST", path, json={**ask, "reason": "  a   "})
    call("raise not doctor", "POST", path,
         json={**ask, "doctorId": w.clinic["users"]["nurse"]})
    call("raise unknown doctor", "POST", path, json={**ask, "doctorId": missing})
    call("raise unknown department", "POST", path,
         json={"departmentId": missing, "urgency": "Routine", "reason": "Please see"})

    urgent = call("raise", "POST", path, who="doctor", json=ask)["data"]
    call("raise duplicate", "POST", path, who="doctor", json=ask)
    department = call("raise department", "POST", path, who="asker", json={
        "departmentId": cardio, "urgency": "Routine", "reason": "x" * 200})["data"]
    emergency = call("raise emergency", "POST", f"/admissions/{second}/consults", who="doctor",
                     json={"departmentId": renal, "doctorId": w.doctor2, "urgency": "Emergency",
                           "reason": "Anuric since night"})["data"]
    call("raise away", "POST", f"/admissions/{away}/consults", who="doctor",
         json={**ask, "urgency": "Routine"})

    def old(name, hours, **values):
        made = add(engine, "ipd_consult_requests", tenantId=w.tenant, branchId=w.branch,
                   admissionId=second, patientId=run_sql(
                       engine, 'SELECT "patientId" FROM ipd_admissions WHERE id = :i',
                       i=second)[0][0],
                   reason=name, requestedByUserId=w.director,
                   requestedAt=datetime.utcnow().replace(microsecond=0) - timedelta(hours=hours),
                   **values)
        return w.alias(made, name)

    old("late routine", 30, departmentId=cardio, urgency="Routine", status="Pending")
    old("fresh urgent", 1, departmentId=cardio, urgency="Urgent", status="Pending")

    call("list", "GET", path, who="doctor")
    call("list reader", "GET", path, who="reader")
    for scope in ("mine", "raised", "all"):
        call(f"queue {scope} doctor", "GET", f"/consults?scope={scope}", who="doctor")
        call(f"queue {scope} doctor2", "GET", f"/consults?scope={scope}", who="doctor2")
    call("queue north", "GET", "/consults?scope=all", who=north)
    call("queue branch", "GET", f"/consults?scope=all&branchId={w.north}")

    one = f"/consults/{urgent['id']}"
    call("accept forbidden", "POST", f"{one}/accept", who="asker")
    call("accept bad id", "POST", "/consults/abc/accept")
    call("accept unknown", "POST", f"/consults/{missing}/accept")
    call("accept not named", "POST", f"{one}/accept", who="doctor")
    call("accept not in department", "POST", f"/consults/{department['id']}/accept",
         who="doctor")
    call("accept", "POST", f"{one}/accept", who="doctor2")
    call("accept again", "POST", f"{one}/accept", who="doctor2")
    call("decline empty", "POST", f"{one}/decline", who="doctor2", json={})
    call("decline bad id and body", "POST", "/consults/abc/decline", json={"reason": "x"})
    call("decline short", "POST", f"/consults/{department['id']}/decline", who="doctor2",
         json={"reason": "no "})
    call("decline", "POST", f"/consults/{department['id']}/decline", who="doctor2",
         json={"reason": " Not for cardiology "})
    call("decline again", "POST", f"/consults/{department['id']}/decline", who="doctor2",
         json={"reason": "Again please"})
    call("cancel forbidden", "POST", f"{one}/cancel", who="reader", json={"reason": "moved"})
    call("cancel not mine", "POST", f"{one}/cancel", who="asker", json={"reason": "moved"})
    call("cancel short", "POST", f"{one}/cancel", who="doctor", json={"reason": "why"})

    def note(name, author=None, kind="Consult", status="Signed", of=admission, **values):
        made = add(engine, "ipd_clinical_notes", tenantId=w.tenant, branchId=w.branch,
                   admissionId=of, patientId=meera, authorId=author or w.doctor2, noteType=kind,
                   status=status, assessment="opinion",
                   **({"signedAt": datetime.utcnow()} if status == "Signed" else {}), **values)
        return w.alias(made, name)

    def visit(doctor, name):
        made = add(engine, "ipd_doctor_visits", tenantId=w.tenant, branchId=w.branch,
                   admissionId=admission, patientId=meera, doctorId=doctor, visitType="Consult",
                   startedAt=datetime.utcnow(), endedAt=datetime.utcnow())
        return w.alias(made, name)

    mine, theirs = visit(w.doctor2, "my visit"), visit(w.doctor, "their visit")

    def complete(step, body, who="doctor2", consult=one):
        call(step, "POST", f"{consult}/complete", who=who, json=body)

    complete("complete empty", {})
    complete("complete bad", {"clinicalNoteId": "1", "visitId": 2, "extra": 1})
    complete("complete unknown note", {"clinicalNoteId": missing})
    complete("complete other admission", {"clinicalNoteId": note("elsewhere", of=second)})
    complete("complete their note", {"clinicalNoteId": note("theirs", author=w.doctor)})
    complete("complete progress note", {"clinicalNoteId": note("progress", kind="Progress")})
    complete("complete draft note", {"clinicalNoteId": note("draft", status="Draft")})
    good = note("opinion")
    complete("complete their visit", {"clinicalNoteId": good, "visitId": theirs})
    complete("complete", {"clinicalNoteId": good, "visitId": mine})
    complete("complete again", {"clinicalNoteId": good})
    call("cancel completed", "POST", f"{one}/cancel", who="doctor", json={"reason": "too late"})
    call("cancel", "POST", f"/consults/{emergency['id']}/cancel", who="doctor",
         json={"reason": " Patient moved "})
    call("list after", "GET", path, who="doctor")
    call("queue completed", "GET", "/consults?scope=all&status=Completed")
    call("queue cancelled", "GET", "/consults?scope=raised&status=Cancelled", who="doctor")

    time.sleep(1.5)  # NestJS notifies after it has answered
    call.log.append(("notices", 0, call._clean(run_sql(
        engine, 'SELECT n.title, n.message, n.type, n."actionLabel", n."actionUrl",'
        ' u.email FROM notifications n JOIN users u ON u.id = n."userId"'
        ' WHERE n."tenantId" = :t ORDER BY n.title, n.message, u.email', t=w.tenant))))
    call.journal()
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return statuses(run(TestClient(app, raise_server_exceptions=False), app.state.engine))


def test_consults(results):
    for step in ("list", "queue all doctor", "queue mine doctor2", "list after"):
        assert results[step][0] == 200 and results[step][1]["data"], (step, results[step])
    for step in ("raise", "raise department", "accept", "decline", "complete", "cancel"):
        assert results[step][0] == 201, (step, results[step])


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report

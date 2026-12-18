"""Admission drafts, alone and against NestJS. Setup: see test_tax_rates.py."""

import os
import uuid
from datetime import date

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import scenario
from tests.harness import differences
from tests.ipd_util import Ipd, World, add, run_sql, statuses
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)


def visit(w, patient, status, department, **values):
    return add(w.engine, "appointments", tenantId=w.tenant, patientId=patient, doctorId=w.doctor,
               departmentId=department, branchId=w.branch, appointmentDate=date.today(),
               startTime="10:00", endTime="10:15", status=status, **values)


def run(client, engine):
    w, other = World(engine), World(engine)
    ward = w.ward("A", 1500, 3)
    asha = w.patient("Asha P", emergencyContact=" Mum ", emergencyPhone="9999999999",
                     insuranceProvider="Acme")
    bina, stranger = w.patient("Bina P"), other.patient("Stranger")
    w.admission(bina, ward["beds"][0], ward)
    department = w.alias(add(engine, "departments", tenantId=w.tenant, name="Med", type="Clinical"), "dept")
    good = w.alias(visit(w, asha, "completed", department, reason=" Cough "), "visit")
    blank = w.alias(visit(w, asha, "checked_in", department), "visit2")
    add(engine, "appointment_prescriptions", tenantId=w.tenant, appointmentId=good, patientId=asha,
        doctorId=w.doctor, diagnosis=(" Flu ", "", "Fever"))
    refused = {s: visit(w, asha, s, department) for s in ("cancelled", "no_show", "scheduled")}
    admitted = visit(w, bina, "completed", department)
    w.user("other", "Helper", "Oz", "Lee")
    w.user("clerk", "Clerk", "Cy", "Lal", slugs=("tenant:ipd.admission:read",))
    call = Ipd(client, w, "/api/v1/ipd/admission-drafts")
    nothing = str(uuid.uuid4())
    body = {"step": 2, "reachedStep": 1, "completedSteps": [2, 0, 2], "emergencySameAsAttendant": True,
            "branchId": w.branch,
            "data": {"patientId": asha, "bedId": ward["beds"][1], "admissionType": "  Planned ",
                     "provisionalDiagnosis": "   ", "attendantIdNumber": " AB123 ", "isMlc": False,
                     "notes": None, "doctorId": "half-typed"}}

    call("empty", "GET")
    call("validate empty", "POST", json={})
    call("validate types", "POST", json={"step": "1", "reachedStep": 21, "completedSteps": [1.5, -1, 30],
                                         "emergencySameAsAttendant": "no", "branchId": "x", "zz": 1,
                                         "data": {"ward": 5, "icdCode": "x" * 65, "isMlc": "y", "qq": 1}})
    call("validate data text", "POST", json={**body, "data": "abc"})
    call("validate data null", "POST", json={**body, "data": None})
    call("validate data absent", "POST", json={k: v for k, v in body.items() if k != "data"})
    call("validate steps", "POST", json={**body, "completedSteps": "x"})
    call("validate many steps", "POST", json={**body, "completedSteps": [1] * 21})
    call("foreign branch", "POST", json={**body, "branchId": other.branch})
    call("clerk", "GET", who="clerk")
    made = call("create", "POST", json=body)["data"]["id"]
    w.names[made] = "<draft>"
    call("create foreign patient", "POST", json={**body, "branchId": None, "data": {
        "patientId": stranger, "bedId": nothing, "consentObtained": True}})
    call("list", "GET")
    call("get", "GET", f"/{made}")
    call("get bad id", "GET", "/abc")
    call("get other user", "GET", f"/{made}", who="other")
    call("get other clinic", "GET", f"/{made}", who=scenario.headers(other.clinic, "director"))
    call("update bad id and body", "PUT", "/abc", json={"zz": 1})
    call("update bad id", "PUT", "/abc", json=body)
    call("update missing", "PUT", f"/{nothing}", json=body)
    call("update", "PUT", f"/{made}", json={**body, "step": 3, "data": {"patientId": "zz"}})

    call("visit bad id", "POST", "/from-appointment/abc")
    call("visit missing", "POST", f"/from-appointment/{nothing}")
    for status, appointment in refused.items():
        call(f"visit {status}", "POST", f"/from-appointment/{appointment}")
    call("visit admitted", "POST", f"/from-appointment/{admitted}")
    call("visit other clinic", "POST", f"/from-appointment/{good}",
         who=scenario.headers(other.clinic, "director"))
    started = call("visit", "POST", f"/from-appointment/{good}")["data"]["id"]
    w.names[started] = "<started>"
    call("visit typed", "PUT", f"/{started}", json={**body, "step": 0, "data": {
        "appointmentId": good, "provisionalDiagnosis": "Mine"}})
    call("visit again", "POST", f"/from-appointment/{good}")
    call("visit blank", "POST", f"/from-appointment/{blank}")

    call("delete", "DELETE", f"/{started}", who="other")
    call("delete own", "DELETE", f"/{started}")
    call("delete again", "DELETE", f"/{started}")
    call("delete bad", "DELETE", "/1")
    run_sql(engine, "UPDATE ipd_admission_drafts SET \"expiresAt\" = '2001-01-01' WHERE id = :i", i=made)
    call("get expired", "GET", f"/{made}")
    call("list purged", "GET")
    for n in range(11):
        call(f"fill {n}", "POST", json={**body, "step": n, "data": {"notes": str(n)}})
    call("list capped", "GET")
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return statuses(run(TestClient(app, raise_server_exceptions=False), app.state.engine))


def test_drafts(results):
    for step in ("list", "get", "update", "list capped", "delete own"):
        assert results[step][0] == 200, step
    for step in ("create", "visit", "visit again", "visit blank"):
        assert results[step][0] == 201, step
    assert results["create"][1]["data"]["data"]["attendantIdNumber"] == "AB123"
    assert results["get other user"][0] == 404 and results["clerk"][0] == 403
    assert len(results["list capped"][1]["data"]) == 10


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report

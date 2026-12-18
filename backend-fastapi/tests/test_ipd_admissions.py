"""Admissions, alone and against NestJS. Setup: see test_tax_rates.py."""

import os
import time
import uuid
from datetime import date, datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import scenario
from tests.harness import differences
from tests.ipd_util import Ipd, World, add, run_sql, statuses
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

ATTENDANT = {"name": " Ravi ", "phone": "9876543210", "relationship": "Spouse", "gender": "Male",
             "age": 40, "idProofType": "Aadhaar", "idNumber": "2345 6789-0123",
             "address": " 1 High St "}


def stamp(**ago) -> str:
    return (datetime.utcnow() - timedelta(**ago)).strftime("%Y-%m-%dT%H:%M:%S.000Z")


def run(client, engine):
    w, other = World(engine), World(engine)
    a = w.ward("A", 1500.5, 5)
    n = w.ward("N", 900, 2, branch=w.north)
    loose = w.alias(add(engine, "procedure_rooms", tenantId=w.tenant, name="Loose", code="L" + w.tag,
                        type="Room", floor="G", building="x", branchId=w.branch,
                        floorId=a["floor"]), "loose")
    loose_bed = w.alias(add(engine, "hospital_beds", tenantId=w.tenant, roomId=loose,
                            branchId=w.branch, bedNumber="L1"), "L1")
    foreign = other.ward("F", 1, 1)
    asha = w.patient("Asha P", phone="9999999999", email="asha@example.test", bloodGroup="O+",
                     allergies=("Penicillin",))
    bina, chit, dev = w.patient("Bina P"), w.patient("Chit P", dateOfBirth=None), w.patient("Dev P")
    stranger = other.patient("Stranger")
    add(engine, "notification_settings", tenantId=w.tenant,
        channelEnabled={"email": True, "sms": True}, eventMatrix={})
    department = w.alias(add(engine, "departments", tenantId=w.tenant, name="Med", type="Clinical"),
                         "dept")
    w.user("nurse", "Nurse", "Nia", "Das", slugs=("tenant:ipd.nursing:vitals",))
    w.user("limited", "Ward", "Lee", "Ward", slugs=("tenant:ipd.admission:read",), branch=w.north)
    far = w.user("northdoc", "Doctors", "Nat", "Ng", branch=w.north)
    off = w.user("offdoc", "Doctor", "Off", "Duty")
    run_sql(engine, 'UPDATE users SET "isActive" = false WHERE id = :i', i=off)
    visit = w.alias(add(engine, "appointments", tenantId=w.tenant, patientId=asha, doctorId=w.doctor,
                        departmentId=department, branchId=w.branch, appointmentDate=date.today(),
                        startTime="10:00", endTime="10:15", status="completed"), "visit")
    cancelled = add(engine, "appointments", tenantId=w.tenant, patientId=asha, doctorId=w.doctor,
                    departmentId=department, branchId=w.branch, appointmentDate=date.today(),
                    startTime="11:00", endTime="11:15", status="cancelled")
    call = Ipd(client, w, "/api/v1/ipd/admissions")
    nothing = str(uuid.uuid4())
    draft = add(engine, "ipd_admission_drafts", tenantId=w.tenant, userId=w.director,
                expiresAt="2099-01-01")
    body = {"patientId": asha, "doctorId": w.doctor, "departmentId": department,
            "bedId": a["beds"][0], "branchId": w.branch, "admissionType": "Planned",
            "admittedOn": stamp(days=2), "expectedDischarge": "2031-05-06", "advanceDeposit": "500.50",
            "provisionalDiagnosis": "Fever", "icdCode": "R50", "chiefComplaints": ["cough"],
            "paymentMode": "Cash", "emergencyContact": "Mum", "emergencyPhone": "123",
            "consentObtained": True, "consentGivenBy": "Patient", "consentSignerName": " Asha ",
            "appointmentId": visit, "draftId": draft, "attendant": ATTENDANT}

    call("empty list", "GET")
    call("validate empty", "POST", json={})
    call("validate types", "POST", json={
        "patientId": 1, "doctorId": "x", "departmentId": 2, "bedId": "y", "branchId": "z",
        "admissionType": "Walk", "admittedOn": "soon", "expectedDischarge": 5,
        "provisionalDiagnosis": "p" * 256, "icdCode": 1, "chiefComplaints": [1], "zz": 1,
        "referralSource": "r" * 121, "paymentMode": "Card", "advanceDeposit": "-1",
        "totalCharges": 1.234, "emergencyContact": 1, "emergencyPhone": "p" * 31,
        "consentObtained": False, "consentGivenBy": "Me", "consentSignerName": "",
        "isMlc": "yes", "mlcNumber": 5, "attendant": {"name": "", "age": 0, "qq": 1}})
    call("validate mlc", "POST", json={**body, "isMlc": True})
    call("validate attendant string", "POST", json={**body, "attendant": "x"})
    call("validate attendant null", "POST", json={**body, "attendant": None})
    call("validate complaints", "POST", json={**body, "chiefComplaints": "x"})
    call("bad id number", "POST", json={**body, "attendant": {**ATTENDANT, "idNumber": "123"}})
    for label, change in {
        "not a doctor": {"doctorId": w.director}, "inactive doctor": {"doctorId": off},
        "doctor elsewhere": {"doctorId": far}, "foreign branch": {"branchId": other.branch},
        "foreign patient": {"patientId": stranger}, "foreign bed": {"bedId": foreign["beds"][0]},
        "other branch bed": {"bedId": n["beds"][0]}, "loose bed": {"bedId": loose_bed},
        "bad department": {"departmentId": nothing}, "bad visit": {"appointmentId": nothing},
        "other visit": {"patientId": bina}, "cancelled visit": {"appointmentId": cancelled},
        "branch of visit": {"branchId": w.north, "bedId": n["beds"][0], "doctorId": far},
    }.items():
        call(f"create {label}", "POST", json={**body, **change})
    call("create needs permission", "POST", who="nurse", json=body)
    run_sql(engine, "UPDATE hospital_beds SET status = 'Reserved', \"reservedForPatientId\" = :p"
                    " WHERE id = :b", p=asha, b=a["beds"][4])
    first = call("create", "POST", json=body)["data"]["id"]
    w.names[first] = "<first>"
    call("create duplicate", "POST", json={**body, "bedId": a["beds"][1], "appointmentId": None})
    call("create taken bed", "POST", json={**body, "patientId": bina, "appointmentId": None})
    second = call("create mlc", "POST", json={
        **body, "patientId": bina, "bedId": a["beds"][1], "appointmentId": None, "draftId": None,
        "admittedOn": None, "expectedDischarge": "2031-05-06T10:00:00Z", "advanceDeposit": None,
        "departmentId": None, "isMlc": True, "mlcNumber": " M1 ", "mlcPoliceStation": " Town ",
        "mlcInformedOn": stamp(hours=1), "mlcOfficerName": "  ", "totalCharges": "12"})["data"]["id"]
    w.names[second] = "<second>"

    for step, query in {
        "all": "", "active": "?status=Active", "ward": "?ward=A", "ward id": f"?wardId={a['ward']}",
        "no ward": "?ward=Zed", "bad ward": "?wardId=abc", "limit": "?limit=1",
        "limit word": "?limit=abc", "bad branch": "?branchId=x", "north": f"?branchId={w.north}",
        "foreign branch": f"?branchId={other.branch}",
    }.items():
        call(f"list {step}", "GET", query)
    call("list limited", "GET", who="limited")
    call("list nurse", "GET", who="nurse")
    call("get", "GET", f"/{first}")
    call("get bad", "GET", "/abc")
    call("get missing", "GET", f"/{nothing}")
    call("get other clinic", "GET", f"/{first}", who=scenario.headers(other.clinic, "director"))
    call("get limited", "GET", f"/{first}", who="limited")

    url = f"/{first}"
    call("update bad id and body", "PATCH", "/abc", json={"zz": 1})
    call("update types", "PATCH", url, json={"doctorId": 1, "admissionType": "x", "provisionalDiagnosis": "",
                                             "emergencyPhone": "", "chiefComplaints": {}, "isMlc": 1})
    call("update nothing", "PATCH", url, json={})
    call("update same", "PATCH", url, json={"doctorId": w.doctor, "departmentId": department,
                                            "expectedDischarge": "2031-05-06", "advanceDeposit": 500.5})
    call("update", "PATCH", url, json={
        "doctorId": w.doctor2, "departmentId": None, "admissionType": "Emergency",
        "expectedDischarge": "2031-07-08", "provisionalDiagnosis": " Flu ", "icdCode": None,
        "chiefComplaints": ["a", "b"], "paymentMode": "Insurance", "policyNumber": "P9",
        "totalCharges": "0", "emergencyContact": " Dad ", "notes": "n", "relationship": "Father"})
    call("update mlc missing", "PATCH", url, json={"isMlc": True})
    call("update mlc", "PATCH", url, json={"isMlc": True, "mlcNumber": " 7 ", "mlcPoliceStation": "P",
                                           "mlcInformedOn": "2026-01-02T03:04:05Z"})
    call("update mlc off", "PATCH", url, json={"isMlc": False, "mlcNumber": 5})
    call("update advance", "PATCH", url, json={"advanceDeposit": 10})
    call("update advance null", "PATCH", url, json={"advanceDeposit": None})
    call("update not doctor", "PATCH", url, json={"doctorId": w.director})
    call("update doctor elsewhere", "PATCH", url, json={"doctorId": far})
    call("update doctor null", "PATCH", url, json={"doctorId": None})
    call("update department", "PATCH", url, json={"departmentId": nothing})
    call("update type null", "PATCH", url, json={"admissionType": None})
    call("update diagnosis null", "PATCH", url, json={"provisionalDiagnosis": None})

    url = f"/{first}/transfer"
    call("transfer empty", "POST", url, json={})
    call("transfer bad", "POST", "/abc/transfer", json={"toBedId": "x", "reason": "a", "transferredAt": "t"})
    move = {"toBedId": a["beds"][2], "reason": " ICU "}
    call("transfer same", "POST", url, json={**move, "toBedId": a["beds"][0]})
    call("transfer occupied", "POST", url, json={**move, "toBedId": a["beds"][1]})
    call("transfer other branch", "POST", url, json={**move, "toBedId": n["beds"][0]})
    call("transfer future", "POST", url, json={**move, "transferredAt": "2090-01-01"})
    call("transfer early", "POST", url, json={**move, "transferredAt": "2000-01-01"})
    call("transfer limited", "POST", url, who="limited", json=move)
    call("transfer", "POST", url, json={**move, "transferredAt": stamp(days=1)})
    call("stays", "GET", f"/{first}/bed-stays")
    call("stays bad", "GET", "/abc/bed-stays")
    call("stays other", "GET", f"/{first}/bed-stays", who=scenario.headers(other.clinic, "director"))

    url = f"/{first}/discharge"
    call("discharge empty", "POST", url, json={})
    call("discharge types", "POST", url, json={"outcome": "Gone", "overrideReason": "short",
                                               "causeOfDeath": 1, "dischargedOn": "x"})
    call("discharge blocked", "POST", url, json={"outcome": "Discharged"})
    ids = {"tenantId": w.tenant, "branchId": w.branch, "admissionId": first, "patientId": asha}
    order = add(engine, "ipd_orders", orderType="Medication", status="Active",
                startAt=datetime.utcnow() - timedelta(days=1), orderedByUserId=w.doctor,
                orderedAt=datetime.utcnow() - timedelta(days=1), statusHistory=[], **ids)
    add(engine, "ipd_medication_administrations", orderId=order, medicationName="Para",
        route="Oral", scheduledAt=datetime.utcnow() - timedelta(hours=3), status="Pending",
        createdByUserId=w.doctor, **ids)
    call("discharge overdue", "POST", url, json={"outcome": "Discharged"})
    died = {"outcome": "Expired", "overrideReason": "Family insisted on leaving"}
    call("expired no time", "POST", url, json=died)
    call("expired future", "POST", url, json={**died, "timeOfDeath": "2090-01-01"})
    call("expired before", "POST", url, json={**died, "timeOfDeath": "2000-01-01"})
    call("expired after discharge", "POST", url, json={**died, "timeOfDeath": stamp(minutes=1),
                                                       "dischargedOn": stamp(hours=2)})
    call("expired no cause", "POST", url, json={**died, "timeOfDeath": stamp(hours=1)})
    call("discharge", "POST", url, json={"outcome": "Discharged", "overrideReason": "  Family insisted  "})
    call("discharge again", "POST", url, json={"outcome": "LAMA"})
    call("update closed", "PATCH", f"/{first}", json={})
    call("transfer closed", "POST", f"/{first}/transfer", json=move)
    call("stays closed", "GET", f"/{first}/bed-stays")
    call("expired", "POST", f"/{second}/discharge", json={
        "outcome": "Expired", "timeOfDeath": stamp(seconds=-2), "dischargedOn": stamp(seconds=-3),
        "causeOfDeath": " Arrest ",
        "deathCertificateRef": " "})
    third = call("create for lama", "POST", json={**body, "patientId": chit, "bedId": a["beds"][3],
                                                  "appointmentId": None, "admittedOn": stamp(days=3)})["data"]["id"]
    w.names[third] = "<third>"
    call("lama", "POST", f"/{third}/discharge", json={"outcome": "LAMA"})
    call("list after", "GET")
    time.sleep(1.5)  # NestJS sends after it has answered
    call.log.append(("messages", 0, run_sql(
        engine, 'SELECT "eventId", channel, status, reason, "recipientMasked" FROM communication_logs'
                ' WHERE "tenantId" = :t ORDER BY "eventId", channel, status', t=w.tenant)))
    call.log.append(("tables", 0, call._clean([
        run_sql(engine, 'SELECT "bedNumber", status FROM hospital_beds WHERE "tenantId" = :t'
                        ' ORDER BY "bedNumber"', t=w.tenant),
        run_sql(engine, 'SELECT kind, amount::text, method, note FROM ipd_deposits WHERE "tenantId" = :t',
                t=w.tenant),
        run_sql(engine, "SELECT status, jsonb_array_length(\"statusHistory\") FROM ipd_orders"
                        ' WHERE "tenantId" = :t', t=w.tenant),
        run_sql(engine, 'SELECT status FROM ipd_medication_administrations WHERE "tenantId" = :t',
                t=w.tenant),
        run_sql(engine, 'SELECT count(*) FROM ipd_admission_drafts WHERE "tenantId" = :t', t=w.tenant),
    ])))
    call.journal()
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return statuses(run(TestClient(app, raise_server_exceptions=False), app.state.engine))


def test_admissions(results):
    for step in ("list all", "get", "update", "stays", "list after"):
        assert results[step][0] == 200, step
    for step in ("create", "create mlc", "transfer", "discharge", "expired", "lama"):
        assert results[step][0] == 201, step
    assert results["get other clinic"][0] == 404
    assert results["create needs permission"][0] == 403
    assert len(results["list all"][1]["data"]) == 2


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report

"""Donors, screenings, eligibility assessments and donation rules, compared with NestJS."""

import os
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import blood_bank_support as bb
from tests import scenario
from tests.harness import differences
from tests.test_tax_rates import app, pytestmark  # noqa: F401

MISSING = "00000000-0000-7000-8000-000000000000"
PDF = b"%PDF-1.4 blood bank report"
# An accepted report is written to <server cwd>/public. The comparison NestJS runs inside the
# read-only source tree, so with NEST_URL set these uploads need BB_COMPARE_UPLOADS=1.
UPLOADS = not os.environ.get("NEST_URL") or bool(os.environ.get("BB_COMPARE_UPLOADS"))


def day(offset: int) -> str:
    return (datetime.now(UTC).date() + timedelta(days=offset)).isoformat()


def audit(call, engine, clinic, step="audit"):
    found = bb.rows(engine, 'SELECT action::text, "entityType", "actorNamespace", "oldData",'
                            ' "newData" FROM activity_logs WHERE "tenantId" = :t'
                            " AND \"entityType\" LIKE 'blood_bank_don%'"
                            ' ORDER BY "createdAt", "entityType", id', t=clinic["tenant"])
    call.log.append((step, 0, call.clean(found)))


def setup(call):
    bank = call("bank", "POST", "/banks", json={"name": "Main"})["data"]["id"]
    for step, name, kind in (("whole", "Whole Blood", "DONATION_TYPE"),
                             ("apheresis", "Apheresis", "DONATION_TYPE"),
                             ("hiv", "HIV", "TEST_TYPE"), ("hbv", "HBV", "TEST_TYPE")):
        call(f"master {step}", "POST", "/masters", json={"type": kind, "name": name})
    return bank


def donor_body(**changes):
    return {"fullName": "Asha Rao", "dateOfBirth": "1990-04-21", "gender": "Female",
            "bloodGroup": "O+", **changes}


def run_donors(client, engine):
    clinic, other = bb.seed(engine), bb.seed(engine)
    bb.seed_user(engine, clinic, "donoronly", slugs=["tenant:blood_bank.donor:read"])
    call = bb.Recorder(client, clinic)
    bank = setup(call)
    patient = bb.patient(engine, clinic)
    foreign_patient = bb.patient(engine, other)
    call.alias(patient, "patient")

    first = call("create", "POST", "/donors", json=donor_body(
        patientId=patient, fullName="  Asha Rao ", gender=" Female ", bloodGroup=" o+ ",
        contactNumber=" 99999 ", address=" 1 Road ", notes=" n "))["data"]["id"]
    second = call("create second", "POST", "/donors", json=donor_body(
        fullName="Bala_K", bloodGroup="AB-", patientId=None))["data"]["id"]
    for step, body in {
        "duplicate patient": donor_body(patientId=patient),
        "foreign patient": donor_body(patientId=foreign_patient),
        "empty": {},
        "types": donor_body(fullName=1, dateOfBirth=5, gender=2, bloodGroup="Z", patientId="x",
                            contactNumber=3, address=[], notes={}),
        "long": donor_body(fullName="x" * 161, gender="g" * 21, contactNumber="1" * 31,
                           address="a" * 1001, notes="n" * 2001),
        "blank": donor_body(fullName="  ", gender=""),
        "dob format": donor_body(dateOfBirth="21-04-1990"),
        "dob unreal": donor_body(dateOfBirth="1990-02-30"),
        "dob future": donor_body(dateOfBirth=day(1)),
        "dob today": donor_body(dateOfBirth=day(0)),
        "dob old": donor_body(dateOfBirth="1899-12-31"),
        "unknown": donor_body(totalDonations=3, eligibilityStatus="ELIGIBLE"),
    }.items():
        call(f"create {step}", "POST", "/donors", json=body)

    call("get", "GET", f"/donors/{first}")
    call("get missing", "GET", f"/donors/{MISSING}")
    call("get bad id", "GET", "/donors/nope")
    call("list", "GET", "/donors")
    for step, params in {
        "search": {"search": "asha"}, "search number": {"search": "DNR", "sortBy": "fullName:ASC"},
        "group": {"filter.bloodGroup": "$in:O+,AB-", "limit": 1, "page": 2},
        "status": {"filter.status": "ACTIVE", "filter.eligibilityStatus": "PENDING_REVIEW"},
        "dates": {"filter.nextEligibleDate": "$lte:2030-01-01",
                  "filter.lastDonationDate": "$btw:2020-01-01,2030-01-01"},
        "bad sort": {"sortBy": "notes:ASC"},
    }.items():
        call(f"list {step}", "GET", "/donors", params=params)

    call("update", "PATCH", f"/donors/{first}", json={
        "fullName": " Asha R ", "bloodGroup": "a+", "contactNumber": None, "notes": "updated"})
    call("update empty", "PATCH", f"/donors/{first}", json={})
    call("update patient", "PATCH", f"/donors/{first}", json={"patientId": patient})
    call("update dob null", "PATCH", f"/donors/{first}", json={"dateOfBirth": None})
    call("update dob future", "PATCH", f"/donors/{first}", json={"dateOfBirth": day(3)})
    call("update name null", "PATCH", f"/donors/{first}", json={"fullName": None})
    call("update blank", "PATCH", f"/donors/{first}", json={"fullName": ""})
    call("update missing", "PATCH", f"/donors/{MISSING}", json={})
    call("status bad", "PATCH", f"/donors/{first}/status", json={"status": "GONE"})
    call("status off", "PATCH", f"/donors/{second}/status", json={"status": "INACTIVE"})
    call("status again", "PATCH", f"/donors/{second}/status", json={"status": "INACTIVE"})
    call("status on", "PATCH", f"/donors/{second}/status", json={"status": "ACTIVE"})

    call("history empty", "GET", f"/donors/{first}/history")
    collections = []
    for index, (status, at) in enumerate((("COMPLETED", "2026-05-01 10:00:00"),
                                          ("COMPLETED", "2026-02-01 23:30:00"),
                                          ("IN_PROGRESS", "2026-06-01 08:00:00"))):
        assessment = bb.one(
            engine, 'INSERT INTO blood_bank_donor_assessments ("tenantId", "donorId",'
                    ' "bloodBankId", "assessedAt", "assessedByUserId", status, reason)'
                    " VALUES (:t, :d, :b, :at, :u, :s, 'r')", t=clinic["tenant"], d=first, b=bank,
            at=at, u=clinic["users"]["director"],
            s=("ELIGIBLE", "TEMPORARILY_DEFERRED", "PERMANENTLY_DEFERRED")[index])
        collections.append(bb.one(
            engine, 'INSERT INTO blood_bank_collections ("tenantId", "collectionNumber",'
                    ' "donorId", "bloodBankId", "assessmentId", "collectedAt", "bloodGroup",'
                    ' "collectorUserId", status, "volumeMl", "donationType") VALUES (:t, :n, :d,'
                    " :b, :a, :at, 'A+', :u, :s, 450, 'WHOLE_BLOOD')", t=clinic["tenant"],
            n=f"COL-{index}", d=first, b=bank, a=assessment, at=at,
            u=clinic["users"]["director"], s=status))
    unit = bb.one(
        engine, 'INSERT INTO blood_bank_units ("tenantId", "unitNumber", "qrToken",'
                ' "collectionId", "donorId", "bloodBankId", "bloodGroup", "collectedAt", version)'
                " VALUES (:t, 'U-1', :q, :c, :d, :b, 'A+', '2026-05-01 10:00:00', 1)",
        t=clinic["tenant"], q=f"q{clinic['tenant']}"[:32], c=collections[0], d=first, b=bank)
    bb.one(engine, 'INSERT INTO blood_bank_tests ("tenantId", "unitId", "testType",'
                   ' "resultStatus", result, "performedAt") VALUES (:t, :u, \'HIV\','
                   " 'ACCEPTABLE', 'neg', '2026-05-02 09:00:00')", t=clinic["tenant"], u=unit)
    bb.one(engine, 'INSERT INTO blood_bank_unit_events ("tenantId", "unitId", "eventType",'
                   ' "toStatus", "occurredAt") VALUES (:t, :u, \'COLLECTED\', \'COLLECTED\','
                   " '2026-05-01 10:00:00')", t=clinic["tenant"], u=unit)
    call("history", "GET", f"/donors/{first}/history")
    call("history missing", "GET", f"/donors/{MISSING}/history")
    call("group locked", "PATCH", f"/donors/{first}", json={"bloodGroup": "B+"})
    call("group same", "PATCH", f"/donors/{first}", json={"bloodGroup": "A+"})
    call("delete in progress", "DELETE", f"/donors/{first}")
    call("delete", "DELETE", f"/donors/{second}")
    call("delete again", "DELETE", f"/donors/{second}")
    call("list after delete", "GET", "/donors")

    call("no permission", "GET", "/donors", who="nobody")
    call("no permission create", "POST", "/donors", who="donoronly", json=donor_body())
    call("check no eligibility read", "GET", f"/donors/{first}/eligibility-check",
         who="donoronly", params={"bloodBankId": bank})
    theirs = scenario.headers(other, "director")
    call("other clinic", "GET", f"/donors/{first}", who=theirs)
    call("other clinic update", "PATCH", f"/donors/{first}", who=theirs, json={"notes": "x"})
    audit(call, engine, clinic)
    return call.log


def run_flow(client, engine):
    """Rules, screenings, assessments and the pre-collection check."""
    clinic = bb.seed(engine)
    call = bb.Recorder(client, clinic)
    bank = setup(call)
    closed = call("bank closed", "POST", "/banks", json={"name": "Closed"})["data"]["id"]
    call("bank off", "PATCH", f"/banks/{closed}/status", json={"status": "INACTIVE"})

    # --- donation rules
    base = {"name": "  Standard ", "intervalValue": "3", "intervalUnit": "MONTHS",
            "effectiveFrom": "2020-01-01"}
    general = call("rule", "POST", "/donation-rules", json=base)["data"]["id"]
    local = call("rule bank", "POST", "/donation-rules", json={
        **base, "name": "Local", "bloodBankId": bank, "donationType": " whole_blood ",
        "intervalValue": 8, "intervalUnit": "WEEKS", "effectiveTo": "2099-01-01",
        "isActive": True})["data"]["id"]
    call("rule blank type", "POST", "/donation-rules",
         json={**base, "name": "Blank", "donationType": "", "isActive": False})
    for step, body in {
        "empty": {},
        "types": {"name": 1, "bloodBankId": "x", "donationType": 2, "intervalValue": "x",
                  "intervalUnit": "YEARS", "effectiveFrom": 1, "effectiveTo": 2,
                  "isActive": "yes"},
        "low": {**base, "intervalValue": 0}, "high": {**base, "intervalValue": 100001},
        "fraction": {**base, "intervalValue": 1.5}, "null value": {**base, "intervalValue": None},
        "format": {**base, "effectiveFrom": "2020-1-1"},
        "unreal": {**base, "effectiveFrom": "2020-02-30"},
        "unreal end": {**base, "effectiveTo": "2020-13-01"},
        "order": {**base, "effectiveTo": "2019-01-01"},
        "bank": {**base, "bloodBankId": MISSING}, "type": {**base, "donationType": "NOPE"},
        "unknown": {**base, "extra": 1},
    }.items():
        call(f"rule validation {step}", "POST", "/donation-rules", json=body)
    call("rule list", "GET", "/donation-rules", params={"sortBy": "name:ASC"})
    call("rule list filtered", "GET", "/donation-rules",
         params={"filter.bloodBankId": "$null", "filter.isActive": "true", "search": "stand"})
    call("rule list by type", "GET", "/donation-rules",
         params={"filter.donationType": "WHOLE_BLOOD", "filter.bloodBankId": bank})
    call("rule get", "GET", f"/donation-rules/{local}")
    call("rule get missing", "GET", f"/donation-rules/{MISSING}")
    call("rule get bad", "GET", "/donation-rules/x")
    call("rule update", "PATCH", f"/donation-rules/{general}",
         json={"name": "General", "intervalValue": 90, "intervalUnit": "DAYS",
               "effectiveTo": None, "bloodBankId": None})
    call("rule update empty", "PATCH", f"/donation-rules/{general}", json={})
    call("rule update order", "PATCH", f"/donation-rules/{general}",
         json={"effectiveTo": "2019-01-01"})
    call("rule update null value", "PATCH", f"/donation-rules/{general}",
         json={"intervalValue": None})
    call("rule update null from", "PATCH", f"/donation-rules/{general}",
         json={"effectiveFrom": None})
    call("rule update null name", "PATCH", f"/donation-rules/{general}", json={"name": None})
    call("rule update active", "PATCH", f"/donation-rules/{general}", json={"isActive": False})
    call("rule status bad", "PATCH", f"/donation-rules/{general}/status", json={})
    call("rule status off", "PATCH", f"/donation-rules/{local}/status",
         json={"isActive": False})
    call("rule status on", "PATCH", f"/donation-rules/{local}/status", json={"isActive": True})
    call("rule no permission", "GET", "/donation-rules", who="nobody")

    # --- screenings
    call("settings", "PUT", "/settings", json={"requiredScreeningTestTypes": ["HIV", "HBV"],
                                              "assessmentValidityHours": 24})
    donor = call("donor", "POST", "/donors", json=donor_body())["data"]["id"]
    gone = call("donor inactive", "POST", "/donors", json=donor_body(fullName="Off"))["data"]["id"]
    call("donor off", "PATCH", f"/donors/{gone}/status", json={"status": "INACTIVE"})
    new = {"donorId": donor, "bloodBankId": bank, "testType": "HIV"}
    hiv = call("screening", "POST", "/screenings", json={
        **new, "testType": " hiv ", "sampleId": " S-1 ", "screenedAt": "2026-03-01T10:00:00Z",
        "remarks": " first "})["data"]["id"]
    hbv = call("screening hbv", "POST", "/screenings",
               json={**new, "testType": "HBV"})["data"]["id"]
    for step, body in {
        "empty": {},
        "types": {"donorId": 1, "bloodBankId": "x", "testType": 2, "sampleId": 3,
                  "screenedAt": "yesterday", "remarks": 4},
        "long": {**new, "testType": "x" * 61, "sampleId": "s" * 81, "remarks": "r" * 2001},
        "future": {**new, "screenedAt": "2099-01-01T00:00:00Z"},
        "donor missing": {**new, "donorId": MISSING}, "donor inactive": {**new, "donorId": gone},
        "bank inactive": {**new, "bloodBankId": closed},
        "bank missing": {**new, "bloodBankId": MISSING}, "test type": {**new, "testType": "NOPE"},
        "unknown": {**new, "resultStatus": "ACCEPTABLE"},
    }.items():
        call(f"screening validation {step}", "POST", "/screenings", json=body)

    check = {"bloodBankId": bank}
    call("check new donor", "GET", f"/donors/{donor}/eligibility-check", params=check)
    for step, params in {
        "no bank": {}, "bad": {"bloodBankId": "x", "donationType": "y" * 61},
        "unknown key": {**check, "extra": "1"}, "bank missing": {"bloodBankId": MISSING},
        "type": {**check, "donationType": "nope"},
    }.items():
        call(f"check {step}", "GET", f"/donors/{donor}/eligibility-check", params=params)
    call("check missing donor", "GET", f"/donors/{MISSING}/eligibility-check", params=check)

    call("verify pending", "POST", f"/screenings/{hiv}/verify")
    for step, body in {
        "empty": {}, "bad": {"resultStatus": "PENDING", "result": 1, "sampleId": "s" * 81},
        "unknown": {"resultStatus": "ACCEPTABLE", "testType": "HIV"},
    }.items():
        call(f"result {step}", "PATCH", f"/screenings/{hiv}/result", json=body)
    call("result", "PATCH", f"/screenings/{hiv}/result",
         json={"resultStatus": "ACCEPTABLE", "result": " non-reactive ", "remarks": None})
    call("result missing", "PATCH", f"/screenings/{MISSING}/result",
         json={"resultStatus": "ACCEPTABLE"})

    def upload(step, screening, name="report.pdf", content=PDF, mime="application/pdf",
               field="file"):
        return call(step, "POST", f"/screenings/{screening}/report",
                    files={field: (name, content, mime)})

    call("report not multipart", "POST", f"/screenings/{hiv}/report", json={})
    call("report no file", "POST", f"/screenings/{hiv}/report", files={"note": (None, "x")})
    upload("report type", hiv, "a.txt", b"x", "text/plain")
    upload("report empty", hiv, content=b"")
    if UPLOADS:
        upload("report", hiv, name=" My report.pdf ", field="anything")
        upload("report png", hiv, "scan.png", b"\x89PNG data", "image/png")
        upload("report jpg", hbv, "scan.jpeg", b"\xff\xd8 data", "image/jpeg")
        upload("report too big", hbv, content=b"x" * (10 * 1024 * 1024 + 1))
    upload("report missing", MISSING)

    call("verify", "POST", f"/screenings/{hiv}/verify", who="checker")
    call("verify again", "POST", f"/screenings/{hiv}/verify")
    call("result verified", "PATCH", f"/screenings/{hiv}/result",
         json={"resultStatus": "REACTIVE"})
    call("cancel verified", "POST", f"/screenings/{hiv}/cancel", json={"reason": "x"})
    upload("report verified", hiv)

    extra = call("screening extra", "POST", "/screenings", json=new)["data"]["id"]
    for step, body in {"empty": {}, "blank": {"reason": "  "}, "long": {"reason": "r" * 2001},
                       "type": {"reason": 5}}.items():
        call(f"cancel {step}", "POST", f"/screenings/{extra}/cancel", json=body)
    call("cancel", "POST", f"/screenings/{extra}/cancel", json={"reason": " spoiled "})
    call("cancel again", "POST", f"/screenings/{extra}/cancel", json={"reason": "x"})
    call("result cancelled", "PATCH", f"/screenings/{extra}/result",
         json={"resultStatus": "ACCEPTABLE"})

    # --- assessments
    decide = {"donorId": donor, "bloodBankId": bank, "status": "ELIGIBLE"}
    call("assess blocked", "POST", "/eligibility", json=decide)
    call("result hbv", "PATCH", f"/screenings/{hbv}/result",
         json={"resultStatus": "ACCEPTABLE", "sampleId": "S-2", "remarks": "ok"})
    call("check unverified", "GET", f"/donors/{donor}/eligibility-check", params=check)
    call("verify hbv", "POST", f"/screenings/{hbv}/verify")
    for step, body in {
        "empty": {},
        "types": {"donorId": "x", "bloodBankId": 1, "status": "NO", "reason": 2, "notes": 3,
                  "deferredUntil": 4, "screeningIds": "abc", "donationType": 5},
        "ids": {**decide, "screeningIds": ["x", "x"]},
        "many": {**decide, "screeningIds": [MISSING] * 51},
        "format": {**decide, "deferredUntil": "soon"},
        "temp no reason": {**decide, "status": "TEMPORARILY_DEFERRED", "reason": "  "},
        "temp no date": {**decide, "status": "TEMPORARILY_DEFERRED", "reason": "r"},
        "temp unreal": {**decide, "status": "TEMPORARILY_DEFERRED", "reason": "r",
                        "deferredUntil": "2030-02-30"},
        "temp past": {**decide, "status": "TEMPORARILY_DEFERRED", "reason": "r",
                      "deferredUntil": day(0)},
        "date without temp": {**decide, "deferredUntil": day(5)},
        "permanent no reason": {**decide, "status": "PERMANENTLY_DEFERRED"},
        "donor": {**decide, "donorId": MISSING}, "bank": {**decide, "bloodBankId": closed},
        "type": {**decide, "donationType": "nope"},
        "screening": {**decide, "screeningIds": [MISSING]},
        "cancelled screening": {**decide, "screeningIds": [extra]},
        "inactive donor": {**decide, "donorId": gone},
    }.items():
        call(f"assess validation {step}", "POST", "/eligibility", json=body)
    good = call("assess", "POST", "/eligibility", json={
        **decide, "notes": " fine ", "reason": " ", "donationType": "whole_blood"})["data"]["id"]
    call("donor after assess", "GET", f"/donors/{donor}")
    call("assess chosen", "POST", "/eligibility", json={
        **decide, "status": "PENDING_REVIEW", "screeningIds": [hiv]})

    with_history = "UPDATE blood_bank_donors SET \"lastDonationDate\" = :d WHERE id = :id"
    bb.one(engine, with_history, d=day(-10), id=donor)
    call("check interval", "GET", f"/donors/{donor}/eligibility-check",
         params={**check, "donationType": "WHOLE_BLOOD"})
    call("check interval general", "GET", f"/donors/{donor}/eligibility-check", params=check)
    call("assess interval", "POST", "/eligibility",
         json={**decide, "donationType": "WHOLE_BLOOD"})
    call("assess temp", "POST", "/eligibility", json={
        **decide, "status": "TEMPORARILY_DEFERRED", "reason": " low Hb ",
        "deferredUntil": day(5), "donationType": "WHOLE_BLOOD"})
    call("donor temp", "GET", f"/donors/{donor}")
    call("check temp", "GET", f"/donors/{donor}/eligibility-check", params=check)
    call("assess temp long", "POST", "/eligibility", json={
        **decide, "status": "TEMPORARILY_DEFERRED", "reason": "travel",
        "deferredUntil": day(400)})
    call("assess permanent", "POST", "/eligibility", json={
        **decide, "status": "PERMANENTLY_DEFERRED", "reason": "history"})
    call("donor permanent", "GET", f"/donors/{donor}")
    call("check permanent", "GET", f"/donors/{donor}/eligibility-check", params=check)
    call("assess after permanent", "POST", "/eligibility", json=decide)

    call("screening list", "GET", "/screenings")
    for step, params in {
        "donor": {"filter.donorId": donor, "filter.testType": "$in:HIV,HBV",
                  "sortBy": "screeningNumber:ASC"},
        "status": {"filter.resultStatus": "CANCELLED", "filter.bloodBankId": bank},
        "date": {"filter.screenedAt": "$lte:2026-03-01T10:00:00", "search": "s-"},
    }.items():
        call(f"screening list {step}", "GET", "/screenings", params=params)
    call("screening get", "GET", f"/screenings/{hiv}")
    call("screening get missing", "GET", f"/screenings/{MISSING}")
    call("assessment list", "GET", "/eligibility")
    call("assessment list filtered", "GET", "/eligibility", params={
        "filter.donorId": donor, "filter.status": "$in:ELIGIBLE,PENDING_REVIEW",
        "filter.bloodBankId": bank, "sortBy": "status:ASC", "limit": 2})
    call("assessment get", "GET", f"/eligibility/{good}")
    call("assessment get missing", "GET", f"/eligibility/{MISSING}")
    call("donor history", "GET", f"/donors/{donor}/history")
    for path in ("/screenings", "/eligibility"):
        call(f"no permission {path}", "GET", path, who="nobody")
        call(f"no permission post {path}", "POST", path, who="nobody", json={})
    audit(call, engine, clinic)
    return call.log


def _results(app, scenario_run):  # noqa: F811
    log = scenario_run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


@pytest.fixture(scope="module")
def donors(app):  # noqa: F811
    return _results(app, run_donors)


@pytest.fixture(scope="module")
def flow(app):  # noqa: F811
    return _results(app, run_flow)


def test_donors(donors):
    assert donors["create"][0] == 201
    assert donors["create"][1]["data"]["donorNumber"] == "DNR-000001"
    assert donors["history"][1]["data"]["previousDonationDates"]
    assert donors["group locked"][0] == 409
    assert donors["delete in progress"][0] == 409
    assert donors["delete"][0] == 200
    assert donors["check no eligibility read"][0] == 403


def test_flow(flow):
    assert flow["rule"][0] == 201
    if UPLOADS:
        assert flow["report"][0] == 201
        assert flow["report too big"][0] == 201
    assert flow["verify"][0] == 201
    assert flow["assess blocked"][0] == 409
    assert flow["assess"][0] == 201
    assert flow["assess interval"][0] == 409
    assert flow["assess after permanent"][0] == 409


def _compare(app, scenario_run, ours):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = scenario_run(client, app.state.engine)
    report = differences(theirs, ours)
    assert not report, report


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_donors_match_nestjs(app, donors):  # noqa: F811
    _compare(app, run_donors, donors)


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_flow_matches_nestjs(app, flow):  # noqa: F811
    _compare(app, run_flow, flow)

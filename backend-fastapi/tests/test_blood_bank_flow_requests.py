"""Requests, cross matches, reservations and issues, compared with NestJS."""

import os
import re
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import blood_bank_support as bb
from tests import scenario
from tests.harness import differences
from tests.test_tax_rates import app, pytestmark  # noqa: F401

MISSING = "00000000-0000-7000-8000-000000000000"
SOON = "2030-05-01T10:30:00.000Z"


def sql(engine, statement: str, **params) -> None:
    with engine.begin() as c:
        c.execute(text(statement), params)


class Stock:
    """Released units with one component each, written straight to the tables."""

    def __init__(self, engine, clinic: dict, bank: str):
        self.engine, self.clinic, self.bank = engine, clinic, bank
        tenant, user = clinic["tenant"], clinic["users"]["director"]
        tag = uuid.uuid4().hex[:8]
        self.donor = bb.one(
            engine, 'INSERT INTO blood_bank_donors ("tenantId", "donorNumber", "fullName",'
                    ' "dateOfBirth", gender, "bloodGroup") VALUES (:t, :n, \'Don Or\','
                    " '1990-01-01', 'MALE', 'O+')", t=tenant, n=f"D-{tag}")
        self.assessment = bb.one(
            engine, 'INSERT INTO blood_bank_donor_assessments ("tenantId", "donorId",'
                    ' "bloodBankId", "assessedByUserId", status) VALUES (:t, :d, :b, :u,'
                    " 'ELIGIBLE')", t=tenant, d=self.donor, b=bank, u=user)

    def component(self, code="PRBC", group="O+", status="AVAILABLE", unit_status="RELEASED",
                  expires="2031-01-01 00:00:00") -> str:
        tenant, tag = self.clinic["tenant"], uuid.uuid4().hex[:12]
        collection = bb.one(
            self.engine, 'INSERT INTO blood_bank_collections ("tenantId", "collectionNumber",'
                         ' "donorId", "bloodBankId", "assessmentId", "collectedAt", "bloodGroup",'
                         ' "collectorUserId", status) VALUES (:t, :n, :d, :b, :a,'
                         " '2026-01-01', :g, :u, 'ABORTED')", t=tenant, n=f"C-{tag}",
            d=self.donor, b=self.bank, a=self.assessment, g=group,
            u=self.clinic["users"]["director"])
        unit = bb.one(
            self.engine, 'INSERT INTO blood_bank_units ("tenantId", "unitNumber", "qrToken",'
                         ' "collectionId", "donorId", "bloodBankId", "bloodGroup",'
                         ' "collectedAt", status, version) VALUES (:t, :n, :q, :c, :d, :b, :g,'
                         " '2026-01-01', :s, 1)", t=tenant, n=f"U-{tag}", q=f"qu-{tag}",
            c=collection, d=self.donor, b=self.bank, g=group, s=unit_status)
        return bb.one(
            self.engine, 'INSERT INTO blood_bank_components ("tenantId", "componentNumber",'
                         ' "qrToken", "unitId", "componentCode", "bloodBankId", "bloodGroup",'
                         ' "collectedAt", "processedAt", "expiresAt", status, version) VALUES'
                         " (:t, :n, :q, :unit, :code, :b, :g, '2026-01-01', '2026-01-01', :e,"
                         " :s, 1)", t=tenant, n=f"K-{tag}", q=f"qc-{tag}", unit=unit, code=code,
            b=self.bank, g=group, e=expires, s=status)


class Recorder(bb.Recorder):
    """Patient numbers are random per run."""

    def clean(self, value):
        if isinstance(value, str) and re.fullmatch(r"P-[0-9a-f]{10}", value):
            return "<patient-number>"
        return super().clean(value)


def run(client, engine):
    clinic, other = bb.seed(engine), bb.seed(engine)
    bb.seed_user(engine, clinic, "desk", slugs=["tenant:blood_bank.issue:create",
                                                "tenant:blood_bank.issue:read"])
    bb.seed_user(engine, clinic, "plain", slugs=["tenant:blood_bank.issue:read"])
    call = Recorder(client, clinic)
    users = clinic["users"]
    for key, value in users.items():
        call.alias(value, key)
    tenant = clinic["tenant"]

    bank = call("bank", "POST", "/banks", json={"name": "Main"})["data"]["id"]
    off = call("bank two", "POST", "/banks", json={"name": "Old"})["data"]["id"]
    call("bank off", "PATCH", f"/banks/{off}/status", json={"status": "INACTIVE"})
    for step, body in {
        "prbc": {"type": "COMPONENT", "name": "PRBC"},
        "ffp": {"type": "COMPONENT", "name": "FFP"},
        "routine": {"type": "REQUEST_PRIORITY", "name": "Routine"},
        "urgent": {"type": "REQUEST_PRIORITY", "name": "Urgent"},
    }.items():
        call(f"master {step}", "POST", "/masters", json=body)
    department = bb.one(engine, "INSERT INTO departments (name, \"tenantId\") VALUES"
                                " ('Surgery', :t)", t=tenant)
    patient = bb.patient(engine, clinic, "Asha Rao")
    other_patient = bb.patient(engine, clinic, "Bo Li")
    foreign_patient = bb.patient(engine, other, "Not Ours")
    sql(engine, 'UPDATE patients SET "bloodGroup" = \'A+\' WHERE id = :id', id=patient)
    stock = Stock(engine, clinic, bank)

    # --- requests
    base = {"patientId": patient, "componentCode": "PRBC", "bloodGroup": "O+", "quantity": 2,
            "priority": "ROUTINE", "requiredAt": SOON}

    def ask(step, who="director", **extra):
        return call(step, "POST", "/requests", who=who, json={**base, **extra})

    full = {"encounterType": "IPD", "encounterId": " E-1 ", "departmentId": department,
            "bloodBankId": bank, "wardName": " W1 ", "bedLabel": "B2",
            "doctorUserId": users["director"], "clinicalIndication": " anaemia ",
            "notes": "n", "quantity": "2", "requiredAt": "2030-05-01T16:00:00+05:30"}
    main = ask("request draft full", **full, idempotencyKey="  key-0001-abc ")["data"]["id"]
    ask("request replay", idempotencyKey="key-0001-abc")
    gone = ask("request to vanish", idempotencyKey="key-vanished-1", patientId=other_patient)
    sql(engine, 'UPDATE blood_bank_requests SET "deletedAt" = now() WHERE id = :id',
        id=gone["data"]["id"])
    ask("request key of a deleted one", idempotencyKey="key-vanished-1")
    second = ask("request submitted", submit=True, quantity=1, requiredAt=SOON)["data"]["id"]
    for step, body in {
        "empty": {}, "types": {"patientId": "x", "encounterType": "ER", "encounterId": 1,
                               "departmentId": 2, "bloodBankId": "y", "wardName": [],
                               "bedLabel": {}, "doctorUserId": "z", "componentCode": 5,
                               "bloodGroup": "C", "quantity": 1.5, "priority": True,
                               "requiredAt": "soon", "clinicalIndication": 1, "notes": 2,
                               "submit": "yes", "idempotencyKey": 3},
        "bounds": {**base, "quantity": 0, "componentCode": "  ", "priority": "p" * 61,
                   "idempotencyKey": "short", "wardName": "w" * 81},
        "quantity text": {**base, "quantity": "many"},
        "unknown": {**base, "status": "APPROVED"},
        "past": {**base, "requiredAt": "2020-01-01T00:00:00Z"},
        "foreign patient": {**base, "patientId": foreign_patient},
        "department": {**base, "departmentId": MISSING},
        "doctor": {**base, "doctorUserId": MISSING},
        "bank missing": {**base, "bloodBankId": MISSING},
        "bank inactive": {**base, "bloodBankId": off},
        "component": {**base, "componentCode": "NOPE"},
        "priority": {**base, "priority": "NOPE"},
        "submit null": {**base, "submit": None, "encounterType": None,
                        "requiredAt": "2030-06-01"},
    }.items():
        call(f"request create {step}", "POST", "/requests", json=body)
    call("request get", "GET", f"/requests/{main}")
    call("request get missing", "GET", f"/requests/{MISSING}")
    call("request get bad id", "GET", "/requests/nope")

    call("update", "PATCH", f"/requests/{main}", json={
        "wardName": "W2", "quantity": "3", "priority": "URGENT", "departmentId": None,
        "notes": None, "requiredAt": "2030-07-01T00:00:00Z"})
    call("update same", "PATCH", f"/requests/{main}", json={"wardName": "W2"})
    call("update nothing", "PATCH", f"/requests/{main}", json={})
    call("update null required", "PATCH", f"/requests/{main}", json={"requiredAt": None})
    call("update null quantity", "PATCH", f"/requests/{main}", json={"quantity": None})
    call("update fixed", "PATCH", f"/requests/{main}",
         json={"patientId": patient, "submit": True, "quantity": 0})
    call("update past", "PATCH", f"/requests/{main}", json={"requiredAt": "2020-01-01"})
    call("update component", "PATCH", f"/requests/{main}", json={"componentCode": "NOPE"})
    call("update missing", "PATCH", f"/requests/{MISSING}", json={"notes": "x"})
    call("update submitted", "PATCH", f"/requests/{second}", json={"notes": "x"})
    call("update back", "PATCH", f"/requests/{main}", json={"quantity": 2})

    call("approve draft", "POST", f"/requests/{main}/approve", who="checker")
    call("acknowledge draft", "POST", f"/requests/{main}/acknowledge", who="checker")
    call("complete draft", "POST", f"/requests/{main}/complete")
    call("reject draft", "POST", f"/requests/{main}/reject", json={"reason": "not valid"})
    call("submit", "POST", f"/requests/{main}/submit")
    call("submit again", "POST", f"/requests/{main}/submit")
    call("acknowledge", "POST", f"/requests/{main}/acknowledge", who="checker")
    call("approve own", "POST", f"/requests/{main}/approve")
    call("approve", "POST", f"/requests/{main}/approve", who="checker")
    call("approve again", "POST", f"/requests/{main}/approve", who="checker")
    call("approve missing", "POST", f"/requests/{MISSING}/approve")
    call("approve bad id", "POST", "/requests/nope/approve")
    call("approve no permission", "POST", f"/requests/{main}/approve", who="desk")

    third = ask("request third", submit=True)["data"]["id"]
    for step, body in {"empty": {}, "short": {"reason": "  a "}, "long": {"reason": "r" * 1001},
                       "extra": {"reason": "fine", "x": 1}, "type": {"reason": 5}}.items():
        call(f"reject {step}", "POST", f"/requests/{third}/reject", who="checker", json=body)
    call("reject", "POST", f"/requests/{third}/reject", who="checker",
         json={"reason": " duplicate "})
    call("submit rejected", "POST", f"/requests/{third}/submit")
    fourth = ask("request fourth", patientId=other_patient)["data"]["id"]
    call("cancel empty", "POST", f"/requests/{fourth}/cancel", json={})
    call("cancel", "POST", f"/requests/{fourth}/cancel", json={"reason": "not needed"})
    call("cancel again", "POST", f"/requests/{fourth}/cancel", json={"reason": "not needed"})

    # --- cross match
    one, two, three = stock.component(), stock.component(), stock.component()
    plasma = stock.component(code="FFP")
    expired = stock.component(expires="2026-01-01 00:00:00")
    quarantined = stock.component(status="QUARANTINE")
    held = stock.component(unit_status="QUARANTINE")
    wrong_group = stock.component(group="B+")
    for name, value in (("one", one), ("two", two), ("three", three)):
        call.alias(value, name)

    def match(step, request, component, **extra):
        return call(step, "POST", "/cross-match", json={
            "requestId": request, "componentId": component, "sampleReference": " S-1 ", **extra})

    for step, body in {
        "empty": {}, "types": {"requestId": 1, "componentId": "x", "sampleReference": ""},
        "long": {"requestId": main, "componentId": one, "sampleReference": "s" * 81, "z": 1},
    }.items():
        call(f"match create {step}", "POST", "/cross-match", json=body)
    match("match unknown request", MISSING, one)
    match("match submitted request", second, one)
    match("match unknown component", main, MISSING)
    match("match expired", main, expired)
    match("match quarantined", main, quarantined)
    match("match unit held", main, held)
    match("match wrong type", main, plasma)
    first = match("match one", main, one)["data"]["id"]
    match("match one again", main, one)
    other_match = match("match two", main, two)["data"]["id"]
    spare = match("match three", main, three, sampleReference="ZZZ")["data"]["id"]

    for step, body in {"empty": {}, "bad": {"status": "PENDING", "remarks": 1},
                       "long": {"status": "COMPATIBLE", "remarks": "r" * 2001}}.items():
        call(f"result {step}", "POST", f"/cross-match/{first}/result", json=body)
    call("verify pending", "POST", f"/cross-match/{first}/verify")
    call("result", "POST", f"/cross-match/{first}/result",
         json={"status": "COMPATIBLE", "remarks": " ok "})
    call("result again", "POST", f"/cross-match/{first}/result", json={"status": "INCOMPATIBLE"})
    call("result two", "POST", f"/cross-match/{other_match}/result",
         json={"status": "COMPATIBLE"})
    call("result spare", "POST", f"/cross-match/{spare}/result",
         json={"status": "INCOMPATIBLE"})
    call("result missing", "POST", f"/cross-match/{MISSING}/result",
         json={"status": "COMPATIBLE"})
    call("verify", "POST", f"/cross-match/{first}/verify", who="checker")
    call("verify again", "POST", f"/cross-match/{first}/verify")
    call("verify missing", "POST", f"/cross-match/{MISSING}/verify")
    call("cancel incompatible", "POST", f"/cross-match/{spare}/cancel", json={})
    spare_two = match("match three again", main, three)["data"]["id"]
    call("match cancel long", "POST", f"/cross-match/{spare_two}/cancel",
         json={"reason": "r" * 1001})
    call("match cancel blank", "POST", f"/cross-match/{spare_two}/cancel",
         json={"reason": "  "})
    call("match cancel again", "POST", f"/cross-match/{spare_two}/cancel", json={})
    spare_three = match("match three third", main, three)["data"]["id"]
    call("match cancel reason", "POST", f"/cross-match/{spare_three}/cancel",
         json={"reason": " wrong sample "})
    call("match get", "GET", f"/cross-match/{first}")
    call("match get missing", "GET", f"/cross-match/{MISSING}")

    call("matrix", "PUT", "/settings", json={"compatibilityMatrix": {"A+": ["O+"]},
                                             "reservationExpiryHours": 1.5})
    match("matrix refuses", main, wrong_group)
    no_group = ask("request no group", submit=True, patientId=other_patient)["data"]["id"]
    call("approve no group", "POST", f"/requests/{no_group}/approve", who="checker")
    match("matrix no patient group", no_group, three)
    allowed = match("matrix allows", main, three)["data"]["id"]
    call("empty matrix", "PUT", "/settings", json={"compatibilityMatrix": {}})
    match("empty matrix refuses", main, stock.component())
    call("matrix off", "PUT", "/settings", json={"compatibilityMatrix": None})

    # --- reservations
    def reserve(step, request, component, cross):
        return call(step, "POST", "/reservations", json={
            "requestId": request, "componentId": component, "crossMatchId": cross})

    call("reserve empty", "POST", "/reservations", json={})
    call("reserve types", "POST", "/reservations",
         json={"requestId": 1, "componentId": "x", "crossMatchId": None, "y": 1})
    reserve("reserve unknown component", main, MISSING, first)
    reserve("reserve unknown request", MISSING, one, first)
    reserve("reserve unknown match", main, one, MISSING)
    reserve("reserve wrong match", main, two, first)
    reserve("reserve pending match", main, three, allowed)
    held_one = reserve("reserve one", main, one, first)["data"]["id"]
    reserve("reserve one again", main, one, first)
    match("match reserved other", no_group, one)
    match("match reserved own open", main, one)
    call("cancel reserved match", "POST", f"/cross-match/{first}/cancel", json={})
    call("request cancel reserved", "POST", f"/requests/{main}/cancel",
         json={"reason": "stop it"})
    held_two = reserve("reserve two", main, two, other_match)["data"]["id"]
    call("result allowed", "POST", f"/cross-match/{allowed}/result",
         json={"status": "COMPATIBLE"})
    reserve("reserve over quantity", main, three, allowed)
    sql(engine, "UPDATE blood_bank_components SET status = 'DISPOSED' WHERE id = :id", id=three)
    reserve("reserve disposed", main, three, allowed)
    sql(engine, "UPDATE blood_bank_components SET status = 'AVAILABLE',"
                " \"expiresAt\" = '2026-01-01' WHERE id = :id", id=three)
    reserve("reserve expired", main, three, allowed)
    sql(engine, "UPDATE blood_bank_components SET \"expiresAt\" = '2031-01-01' WHERE id = :id",
        id=three)

    for step, body in {"empty": {}, "short": {"reason": " a "}, "type": {"reason": []}}.items():
        call(f"release {step}", "POST", f"/reservations/{held_two}/release", json=body)
    call("release missing", "POST", f"/reservations/{MISSING}/release",
         json={"reason": "mistake"})
    call("release", "POST", f"/reservations/{held_two}/release", json={"reason": " swap "})
    call("release again", "POST", f"/reservations/{held_two}/release", json={"reason": "swap"})
    again = reserve("reserve two again", main, two, other_match)["data"]["id"]
    sql(engine, "UPDATE blood_bank_components SET status = 'EXPIRED' WHERE id = :id", id=two)
    call("release expired component", "POST", f"/reservations/{again}/release",
         json={"reason": "expired"})
    sql(engine, "UPDATE blood_bank_components SET status = 'AVAILABLE' WHERE id = :id", id=two)

    # the unique index catches what the count does not see
    ghost = reserve("reserve two third", main, two, other_match)["data"]["id"]
    sql(engine, 'UPDATE blood_bank_reservations SET "deletedAt" = now() WHERE id = :id',
        id=ghost)
    sql(engine, "UPDATE blood_bank_components SET status = 'AVAILABLE' WHERE id = :id", id=two)
    reserve("reserve index refuses", main, two, other_match)
    sql(engine, "UPDATE blood_bank_reservations SET status = 'RELEASED' WHERE id = :id",
        id=ghost)
    held_two = reserve("reserve two fourth", main, two, other_match)["data"]["id"]
    call("reservation get", "GET", f"/reservations/{held_one}")
    call("reservation get missing", "GET", f"/reservations/{MISSING}")

    # --- issues
    def issue(step, reservation, who="director", **extra):
        return call(step, "POST", "/issues", who=who,
                    json={"reservationId": reservation, **extra})

    call("issue empty", "POST", "/issues", json={})
    call("issue types", "POST", "/issues", json={
        "reservationId": 1, "receivingDepartmentId": "x", "receivedByName": 2,
        "remarks": 3, "authorizedByUserId": "y", "idempotencyKey": "k", "extra": 1})
    issue("issue unknown reservation", MISSING)
    issue("issue desk unauthorised", held_one, who="desk")
    issue("issue desk self", held_one, who="desk", authorizedByUserId=users["desk"])
    issue("issue desk unknown", held_one, who="desk", authorizedByUserId=MISSING)
    issue("issue desk weak", held_one, who="desk", authorizedByUserId=users["plain"])
    issue("issue no permission", held_one, who="plain")
    issue("issue department", held_one, receivingDepartmentId=MISSING)

    def with_state(step, statement, undo, **params):
        sql(engine, statement, **params)
        issue(step, held_one)
        sql(engine, undo, **params)

    with_state("issue reservation expired",
               "UPDATE blood_bank_reservations SET \"expiresAt\" = '2026-01-01' WHERE id = :id",
               'UPDATE blood_bank_reservations SET "expiresAt" = NULL WHERE id = :id',
               id=held_one)
    with_state("issue component expired",
               "UPDATE blood_bank_components SET \"expiresAt\" = '2026-01-01' WHERE id = :id",
               "UPDATE blood_bank_components SET \"expiresAt\" = '2031-01-01' WHERE id = :id",
               id=one)
    with_state("issue component status",
               "UPDATE blood_bank_components SET status = 'EXPIRED' WHERE id = :id",
               "UPDATE blood_bank_components SET status = 'RESERVED' WHERE id = :id", id=one)
    with_state("issue no match",
               "UPDATE blood_bank_cross_matches SET status = 'CANCELLED' WHERE id = :id",
               "UPDATE blood_bank_cross_matches SET status = 'COMPATIBLE' WHERE id = :id",
               id=first)
    with_state("issue request state",
               "UPDATE blood_bank_requests SET status = 'CANCELLED' WHERE id = :id",
               "UPDATE blood_bank_requests SET status = 'APPROVED' WHERE id = :id", id=main)

    issued = issue("issue by desk", held_one, who="desk", authorizedByUserId=users["checker"],
                   receivingDepartmentId=department, receivedByName=" Nurse Joy ",
                   remarks=" fine ", idempotencyKey=" issue-key-1 ")["data"]["id"]
    issue("issue replay", held_one, idempotencyKey="issue-key-1")
    issue("issue consumed", held_one)
    call("request after first issue", "GET", f"/requests/{main}")
    last = issue("issue second", held_two, authorizedByUserId=users["desk"])["data"]["id"]
    call("request fulfilled", "GET", f"/requests/{main}")
    call("release consumed", "POST", f"/reservations/{held_two}/release",
         json={"reason": "too late"})
    match("match fulfilled request", main, three)
    # a second open issue for one component is stopped by the index
    sql(engine, "UPDATE blood_bank_reservations SET status = 'ACTIVE' WHERE id = :id",
        id=held_two)
    sql(engine, "UPDATE blood_bank_components SET status = 'RESERVED' WHERE id = :id", id=two)
    sql(engine, "UPDATE blood_bank_requests SET status = 'PARTIALLY_FULFILLED' WHERE id = :id",
        id=main)
    issue("issue index refuses", held_two)
    sql(engine, "UPDATE blood_bank_reservations SET status = 'CONSUMED' WHERE id = :id",
        id=held_two)
    sql(engine, "UPDATE blood_bank_components SET status = 'ISSUED' WHERE id = :id", id=two)
    call("issue get", "GET", f"/issues/{issued}")
    call("issue get missing", "GET", f"/issues/{MISSING}")

    # --- completing
    call("complete partial", "POST", f"/requests/{main}/complete")
    call("complete again", "POST", f"/requests/{main}/complete")
    call("cancel completed", "POST", f"/requests/{main}/cancel", json={"reason": "late one"})

    # --- lists
    def transfusion(issue_id, component, status, deleted=False):
        sql(engine, 'INSERT INTO blood_bank_transfusions ("tenantId", "transfusionNumber",'
                    ' "patientId", "requestId", "issueId", "componentId", "unitId",'
                    ' "startedAt", "recordedByUserId", status, "deletedAt") SELECT :t, :n, :p,'
                    ' :r, :i, c.id, c."unitId", now(), :u, :s, CASE WHEN :d THEN now() END'
                    " FROM blood_bank_components c WHERE c.id = :c", t=tenant,
            n=f"TF-{uuid.uuid4().hex[:8]}", p=patient, r=main, i=issue_id, c=component,
            u=users["director"], s=status, d=deleted)

    returnable = {"returnable": "true", "patientId": patient}
    call("issues returnable all", "GET", "/issues", params=returnable)
    transfusion(issued, one, "STOPPED")
    transfusion(last, two, "COMPLETED")
    call("issues returnable", "GET", "/issues", params=returnable)
    call("issues returnable false", "GET", "/issues", params={"returnable": "false", "patientId": patient})
    sql(engine, 'UPDATE blood_bank_transfusions SET "deletedAt" = now() WHERE "issueId" = :i',
        i=last)
    call("issues returnable deleted transfusion", "GET", "/issues", params=returnable)
    mine = {"patientId": patient}
    for resource, ids in (
        ("requests", mine),
        ("cross-match", {"requestId": main, "componentId": one, **mine}),
        ("reservations", {"requestId": main, "componentId": one, **mine}),
        ("issues", {"requestId": main, "componentId": one, **mine}),
    ):
        call(f"own {resource} list", "GET", f"/{resource}")
        call(f"own {resource} other clinic", "GET", f"/{resource}",
             who=scenario.headers(other, "director"))
        call(f"{resource} page", "GET", f"/{resource}",
             params={**mine, "limit": 1, "page": 2})
        for key, value in ids.items():
            call(f"{resource} by {key}", "GET", f"/{resource}", params={key: value})
        call(f"{resource} bad query", "GET", f"/{resource}", params={
            "status": "NOPE", "page": 0, "limit": 101, "patientId": "x", "search": "s" * 81})
        call(f"{resource} unknown query", "GET", f"/{resource}",
             params={"filter.tenantId": other["tenant"]})
        call(f"{resource} none", "GET", f"/{resource}", who="nobody")
    call("requests filters", "GET", "/requests", params={
        "status": "COMPLETED", "componentCode": "PRBC", "bloodGroup": "O+", "priority": "URGENT",
        "doctorUserId": users["director"], "bloodBankId": bank})
    call("requests department", "GET", "/requests", params={"departmentId": department})
    call("requests required", "GET", "/requests", params={
        **mine, "requiredFrom": "2030-05-01T10:30:00Z",
        "requiredTo": "2030-05-01T16:00:00+05:30", "sortBy": "createdAt:ASC"})
    call("requests created", "GET", "/requests",
         params={**mine, "createdFrom": "2020-01-01", "createdTo": "2020-01-02"})
    call("requests bad date", "GET", "/requests", params={"createdFrom": "x", "requiredTo": "y"})
    call("requests search", "GET", "/requests", params={**mine, "search": " 000002"})
    call("requests search hit", "GET", "/requests",
         params={**mine, "search": "000002", "sortBy": "requestNumber:ASC"})
    call("requests sort required", "GET", "/requests",
         params={**mine, "sortBy": "requestNumber:DESC", "limit": 3})
    call("matches status", "GET", "/cross-match", params={
        **mine, "status": "COMPATIBLE", "search": "S-1", "sortBy": "crossMatchNumber:ASC"})
    call("matches performed", "GET", "/cross-match",
         params={**mine, "search": "ZZZ", "sortBy": "performedAt:DESC"})
    call("reservations status", "GET", "/reservations", params={
        **mine, "status": "CONSUMED", "sortBy": "expiresAt:ASC", "search": "RSV"})
    call("issues status", "GET", "/issues", params={
        **mine, "status": "ISSUED", "sortBy": "issueNumber:ASC", "search": "ISS-"})

    for name in ("requests", "cross-match", "reservations", "issues"):
        call(f"{name} no token", "GET", f"/{name}", who={"x-tenant-subdomain": clinic["slug"]})
    for name, body in (("requests", base), ("cross-match", {}), ("reservations", {}),
                       ("issues", {})):
        call(f"{name} post refused", "POST", f"/{name}", who="nobody", json=body)
    for step, path in (("request", f"/requests/{main}"), ("match", f"/cross-match/{first}"),
                       ("reservation", f"/reservations/{held_one}"),
                       ("issue", f"/issues/{issued}")):
        call(f"{step} foreign", "GET", path, who=scenario.headers(other, "director"))

    for label, query in (
        ("audit", 'SELECT action::text, "entityType", "actorNamespace", "actorUserId"::text,'
                  ' "oldData", "newData" FROM activity_logs WHERE "tenantId" = :t'
                  ' ORDER BY "createdAt", "entityType", action::text, "newData"::text'),
        ("events", 'SELECT "eventType", "fromStatus", "toStatus", "actorUserId"::text,'
                   ' "refType", "refId"::text, "componentId"::text, data FROM'
                   ' blood_bank_unit_events WHERE "tenantId" = :t ORDER BY "createdAt", "eventType"'),
        ("requests rows", 'SELECT "requestNumber", status, "fulfilledQuantity", quantity,'
                          ' "requiredAt"::text, "decisionReason", notes, "departmentId"::text'
                          ' FROM blood_bank_requests WHERE "tenantId" = :t'
                          ' ORDER BY "requestNumber"'),
        ("components", 'SELECT status, version FROM blood_bank_components WHERE "tenantId" = :t'
                       ' ORDER BY "createdAt", id'),
    ):
        call.log.append((label, 0, call.clean(bb.rows(engine, query, t=tenant))))
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_flow(results):
    status = {step: value[0] for step, value in results.items()}
    assert status["request draft full"] == 201 and status["request replay"] == 200
    assert results["approve own"][0] == 403
    assert results["approve"][1]["data"]["status"] == "APPROVED"
    assert results["reserve index refuses"][1]["message"] == "Unit is already reserved"
    assert results["issue index refuses"][1]["message"] == "Unit is already issued"
    assert status["issue by desk"] == 201 and status["issue replay"] == 200
    assert results["request fulfilled"][1]["data"]["status"] == "FULFILLED"
    assert results["issues returnable all"][1]["meta"]["totalItems"] == 2
    assert results["issues returnable"][1]["meta"]["totalItems"] == 1
    for name, mine in (("requests", 6), ("cross-match", None), ("reservations", None),
                       ("issues", 2)):
        total = results[f"own {name} list"][1]["meta"]["totalItems"]
        assert total == mine if mine else total > 0
        assert results[f"own {name} other clinic"][1]["meta"]["totalItems"] == 0
    for step in ("request", "match", "reservation", "issue"):
        assert status[f"{step} foreign"] == 404
    assert 429 not in status.values()


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    report = differences([s for s in theirs if not s[0].startswith("own ")], results)
    assert not report, report

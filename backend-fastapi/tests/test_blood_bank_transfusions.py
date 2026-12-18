"""Transfusions, reactions, returns, disposals and wastage, compared with NestJS.

The stock these start from (units, components, requests, issues) is written straight
into the database, so the test does not depend on the routes that create it.
"""

import os
import uuid

import httpx
import pytest
from fastapi.testclient import TestClient

from tests import blood_bank_support as bb
from tests import scenario
from tests.harness import differences
from tests.test_tax_rates import app, pytestmark  # noqa: F401

MISSING = "00000000-0000-7000-8000-000000000000"
# A filter per list that no other clinic can match (see `isolation` below).
ROUTES = {"transfusions": "patientId", "reactions": "patientId", "returns": "requestId",
          "disposals": "bloodBankId", "wastage": "bloodBankId"}


class Stock:
    def __init__(self, engine, clinic: dict, bank: str):
        self.engine, self.clinic, self.bank, self.made = engine, clinic, bank, 0
        self.donor = bb.one(
            engine, 'INSERT INTO blood_bank_donors ("tenantId", "donorNumber", "fullName",'
                    ' "dateOfBirth", gender, "bloodGroup")'
                    " VALUES (:t, 'D-1', 'Don Or', '1990-01-01', 'male', 'O+')",
            t=clinic["tenant"])

    def unit(self, status="PROCESSED") -> str:
        self.made += 1
        n, t = self.made, self.clinic["tenant"]
        collection = bb.one(
            self.engine, 'INSERT INTO blood_bank_collections ("tenantId", "collectionNumber",'
                         ' "donorId", "bloodBankId", "assessmentId", "collectedAt",'
                         ' "bloodGroup", "collectorUserId") VALUES (:t, :n, :d, :b,'
                         " :a, '2026-01-01 08:00:00', 'O+', :u)",
            t=t, n=f"COL-{n}", d=self.donor, b=self.bank, a=self._assessment(),
            u=self.clinic["users"]["director"])
        return bb.one(
            self.engine, 'INSERT INTO blood_bank_units ("tenantId", "unitNumber", "qrToken",'
                         ' "collectionId", "donorId", "bloodBankId", "bloodGroup",'
                         ' "collectedAt", "volumeMl", status, version) VALUES (:t, :n, :q, :c,'
                         " :d, :b, 'O+', '2026-01-01 08:00:00', 450, :s, 1)",
            t=t, n=f"UNIT-{n:03d}", q=uuid.uuid4().hex, c=collection, d=self.donor,
            b=self.bank, s=status)

    def _assessment(self) -> str:
        return bb.one(
            self.engine, 'INSERT INTO blood_bank_donor_assessments ("tenantId", "donorId",'
                         ' "bloodBankId", "assessedByUserId", status)'
                         " VALUES (:t, :d, :b, :u, 'ELIGIBLE')",
            t=self.clinic["tenant"], d=self.donor, b=self.bank,
            u=self.clinic["users"]["director"])

    def component(self, status="AVAILABLE", unit=None, expires="2030-01-01 00:00:00",
                  before=None) -> tuple[str, str]:
        unit = unit or self.unit()
        self.made += 1
        n = self.made
        component = bb.one(
            self.engine, 'INSERT INTO blood_bank_components ("tenantId", "componentNumber",'
                         ' "qrToken", "unitId", "componentCode", "bloodBankId", "bloodGroup",'
                         ' "collectedAt", "processedAt", "expiresAt", "volumeMl", status,'
                         ' "statusBeforeDisposal", version) VALUES (:t, :n, :q, :u, \'PRBC\','
                         " :b, 'O+', '2026-01-01 08:00:00', '2026-01-01 09:00:00', :e, 300,"
                         " :s, :p, 1)",
            t=self.clinic["tenant"], n=f"CMP-{n:03d}", q=uuid.uuid4().hex, u=unit, b=self.bank,
            e=expires, s=status, p=before)
        return component, unit

    def issued(self, patient: str, expires="2030-01-01 00:00:00", quantity=1, fulfilled=1,
               status="FULFILLED", component_status="ISSUED", issue_status="ISSUED") -> dict:
        component, unit = self.component(component_status, expires=expires)
        self.made += 1
        n, t, user = self.made, self.clinic["tenant"], self.clinic["users"]["director"]
        request = bb.one(
            self.engine, 'INSERT INTO blood_bank_requests ("tenantId", "requestNumber",'
                         ' "patientId", "componentCode", "bloodGroup", quantity, priority,'
                         ' "requiredAt", "requestedByUserId", "fulfilledQuantity", status)'
                         " VALUES (:t, :n, :p, 'PRBC', 'O+', :q, 'ROUTINE',"
                         " '2026-01-02 10:00:00', :u, :f, :s)",
            t=t, n=f"REQ-{n}", p=patient, q=quantity, u=user, f=fulfilled, s=status)
        issue = bb.one(
            self.engine, 'INSERT INTO blood_bank_issues ("tenantId", "issueNumber",'
                         ' "requestId", "patientId", "componentId", "unitId",'
                         ' "issuedByUserId", "authorizedByUserId", status)'
                         " VALUES (:t, :n, :r, :p, :c, :i, :u, :u, :s)",
            t=t, n=f"ISS-{n}", r=request, p=patient, c=component, i=unit, u=user,
            s=issue_status)
        return {"issue": issue, "component": component, "unit": unit, "request": request}


def run(client, engine):
    clinic = bb.seed(engine)
    call = bb.Recorder(client, clinic)
    requester = {"disposal create only": "tenant:blood_bank.disposal:create"}
    bb.seed_user(engine, clinic, "requester", slugs=list(requester.values()))
    bank = call("bank", "POST", "/banks", json={"name": "Main"})["data"]["id"]
    for kind, name in (("RETURN_REASON", "Unused"), ("DISPOSAL_REASON", "Damaged"),
                       ("WASTAGE_REASON", "Spill"), ("REACTION_CATEGORY", "Fever"),
                       ("COMPONENT", "PRBC")):
        call(f"master {kind}", "POST", "/masters", json={"type": kind, "name": name})
    stock = Stock(engine, clinic, bank)
    patient = bb.patient(engine, clinic)

    for path, scope in ROUTES.items():
        call(f"{path} empty list", "GET", f"/{path}", params={scope: MISSING})
        call(f"{path} no permission", "GET", f"/{path}", who="nobody")
        call(f"{path} post no permission", "POST", f"/{path}", who="nobody", json={})
        call(f"{path} missing", "GET", f"/{path}/{MISSING}")
        call(f"{path} bad id", "GET", f"/{path}/nope")
        call(f"{path} empty body", "POST", f"/{path}", json={})
        call(f"{path} bad query", "GET", f"/{path}", params={
            "page": "0", "limit": "101", "search": "x" * 81, "status": "NOPE",
            "bloodGroup": "Z", "patientId": "no", "junk": "1"})

    transfusions(call, stock, patient)
    returns(call, engine, clinic, stock, patient)
    disposals(call, engine, clinic, stock)
    wastage(call, stock)

    # NestJS passes these lists a query builder, so nestjs-paginate drops its tenant
    # `where` and returns every clinic's rows. Checked here, not compared.
    other = scenario.headers(bb.seed(engine), "director")
    filters = foreign_records(call, engine, clinic, other)

    tenant = clinic["tenant"]
    for step, sql in {
        "events": 'SELECT "eventType", "fromStatus", "toStatus", "refType", "refId"::text,'
                  ' "actorUserId"::text, "unitId"::text, "componentId"::text, data,'
                  ' CASE WHEN "occurredAt" < \'2026-02-01\' THEN "occurredAt"::text END'
                  ' FROM blood_bank_unit_events WHERE "tenantId" = :t'
                  ' ORDER BY "createdAt", "eventType", "unitId"',
        "audit": 'SELECT action, "entityType", "entityId"::text, "oldData", "newData"'
                 ' FROM activity_logs WHERE "tenantId" = :t ORDER BY "createdAt", "entityType"',
        "components": 'SELECT "componentNumber", status, "statusBeforeDisposal", version'
                      ' FROM blood_bank_components WHERE "tenantId" = :t ORDER BY 1',
        "units": 'SELECT "unitNumber", status, version FROM blood_bank_units'
                 ' WHERE "tenantId" = :t ORDER BY 1',
        "issues": 'SELECT "issueNumber", status FROM blood_bank_issues'
                  ' WHERE "tenantId" = :t ORDER BY 1',
        "requests": 'SELECT "requestNumber", status, "fulfilledQuantity"'
                    ' FROM blood_bank_requests WHERE "tenantId" = :t ORDER BY 1',
    }.items():
        call.log.append((step, 0, call.clean(bb.rows(engine, sql, t=tenant))))
    # Last: where NestJS leaks, the foreign ids would shift the aliases of later steps.
    for path in ROUTES:
        call(f"isolation {path}", "GET", f"/{path}", who=other)
        call(f"isolation {path} filtered", "GET", f"/{path}", params=filters[path], who=other)
    return call.log


def foreign_records(call, engine, clinic, other):
    """Another clinic cannot read or change this clinic's records, by filter or by id."""
    def first(table, column="id"):
        return bb.rows(engine, f'SELECT "{column}"::text FROM {table} WHERE "tenantId" = :t'
                               ' ORDER BY "createdAt", id LIMIT 1', t=clinic["tenant"])[0][0]

    tables = {"transfusions": "blood_bank_transfusions",
              "reactions": "blood_bank_transfusion_reactions", "returns": "blood_bank_returns",
              "disposals": "blood_bank_disposals", "wastage": "blood_bank_wastage"}
    filters = {path: {scope: first(tables[path], scope)} for path, scope in ROUTES.items()}
    for path in ROUTES:
        call(f"foreign get {path}", "GET", f"/{path}/{first(tables[path])}", who=other)

    reason = {"reason": "not yours"}
    for path, action, body in (
        ("transfusions", "monitoring", {"observation": {}}), ("transfusions", "complete", None),
        ("transfusions", "stop", reason),
        ("returns", "evaluate", {"outcome": "AVAILABLE", "evaluation": "not yours"}),
        ("disposals", "review", None), ("disposals", "approve", {}),
        ("disposals", "reject", reason), ("disposals", "execute", None),
        ("disposals", "cancel", None), ("wastage", "approve", None), ("wastage", "reject", reason),
    ):
        kwargs = {} if body is None else {"json": body}
        call(f"foreign {path} {action}", "POST", f"/{path}/{first(tables[path])}/{action}",
             who=other, **kwargs)
    call("foreign reaction update", "PATCH", f"/reactions/{first(tables['reactions'])}",
         who=other, json={"notes": "x"})
    issue, component = first("blood_bank_issues"), first("blood_bank_components")
    for step, path, body in (
        ("transfusion", "transfusions", {"issueId": issue}),
        ("reaction", "reactions", {"transfusionId": first(tables["transfusions"]),
                                   "occurredAt": "2026-01-05T11:00:00Z"}),
        ("return", "returns", {"issueId": issue, "reason": "UNUSED"}),
        ("disposal", "disposals", {"componentId": component, "reasonCode": "DAMAGED"}),
        ("wastage", "wastage", {"componentId": component, "reasonCode": "SPILL",
                                "wastedAt": "2026-01-06T09:00:00Z"}),
    ):
        call(f"foreign create {step}", "POST", f"/{path}", who=other, json=body)
    return filters


def transfusions(call, stock, patient):
    one, two = stock.issued(patient), stock.issued(patient)
    reserved = stock.issued(patient, component_status="RESERVED")
    used = stock.issued(patient, issue_status="RETURNED")

    for step, body in {
        "types": {"issueId": "x", "startedAt": "soon", "remarks": 5},
        "long": {"issueId": MISSING, "remarks": "r" * 2001},
        "unknown issue": {"issueId": MISSING},
        "future": {"issueId": one["issue"], "startedAt": "2099-01-01T00:00:00Z"},
        "not issued component": {"issueId": reserved["issue"]},
        "not issued issue": {"issueId": used["issue"]},
    }.items():
        call(f"transfusion {step}", "POST", "/transfusions", json=body)
    first = call("transfusion start", "POST", "/transfusions", json={
        "issueId": one["issue"], "startedAt": "2026-01-05T10:00:00Z",
        "remarks": " ward 3 "})["data"]["id"]
    call("transfusion again", "POST", "/transfusions", json={"issueId": one["issue"]})
    second = call("transfusion start now", "POST", "/transfusions",
                  json={"issueId": two["issue"]})["data"]["id"]

    path = f"/transfusions/{first}"
    for step, body in {
        "empty": {}, "array": {"observation": []}, "text": {"observation": "x"},
        "bad time": {"observation": {}, "recordedAt": "x"},
        "future": {"observation": {}, "recordedAt": "2099-01-01T00:00:00Z"},
        "large": {"observation": {"k": "v" * 8000}},
    }.items():
        call(f"monitoring {step}", "POST", f"{path}/monitoring", json=body)
    call("monitoring one", "POST", f"{path}/monitoring", json={
        "observation": {"pulse": 80, "bp": "120/80", "recordedByUserId": "spoof"},
        "recordedAt": "2026-01-05T10:15:00+05:30"})
    call("monitoring two", "POST", f"{path}/monitoring", json={"observation": {"temp": 37.5}})
    call("transfusion complete", "POST", f"{path}/complete")
    call("transfusion complete again", "POST", f"{path}/complete")
    call("monitoring after complete", "POST", f"{path}/monitoring", json={"observation": {}})
    call("stop completed", "POST", f"{path}/stop", json={"reason": "too late"})
    call("complete missing", "POST", f"/transfusions/{MISSING}/complete")
    for step, body in {"empty": {}, "short": {"reason": " a "},
                       "long": {"reason": "r" * 1001}}.items():
        call(f"stop {step}", "POST", f"/transfusions/{second}/stop", json=body)
    call("stop", "POST", f"/transfusions/{second}/stop", json={"reason": " chills "})
    call("transfusion get", "GET", path)

    # --- reactions
    for step, body in {
        "types": {"transfusionId": 1, "occurredAt": "x", "category": "c" * 61, "notes": 2},
        "unknown": {"transfusionId": MISSING, "occurredAt": "2026-01-05T11:00:00Z"},
        "future": {"transfusionId": first, "occurredAt": "2099-01-01T00:00:00Z"},
        "bad category": {"transfusionId": first, "occurredAt": "2026-01-05T11:00:00Z",
                         "category": "NOPE"},
    }.items():
        call(f"reaction {step}", "POST", "/reactions", json=body)
    reaction = call("reaction report", "POST", "/reactions", json={
        "transfusionId": first, "occurredAt": "2026-01-05T11:00:00Z", "category": " FEVER ",
        "notes": " shivers "})["data"]["id"]
    call("reaction second report", "POST", "/reactions",
         json={"transfusionId": first, "occurredAt": "2026-01-05T12:00:00Z"})
    path = f"/reactions/{reaction}"
    call("reaction nothing", "PATCH", path, json={})
    call("reaction bad status", "PATCH", path, json={"investigationStatus": "DONE"})
    call("reaction resolve without", "PATCH", path, json={"investigationStatus": "RESOLVED"})
    call("reaction notes null", "PATCH", path, json={"notes": None})
    call("reaction investigate", "PATCH", path,
         json={"investigationStatus": "UNDER_INVESTIGATION", "notes": " lab "})
    call("reaction backwards", "PATCH", path, json={"investigationStatus": "REPORTED"})
    call("reaction resolve", "PATCH", path,
         json={"investigationStatus": "RESOLVED", "resolution": " febrile "})
    call("reaction resolved again", "PATCH", path, json={"notes": "x"})
    call("reaction update missing", "PATCH", f"/reactions/{MISSING}", json={"notes": "x"})
    call("reaction get", "GET", path)
    call("reaction list", "GET", "/reactions", params={
        "patientId": patient, "limit": 1, "sortBy": "reactionNumber:ASC"})
    call("reaction filtered", "GET", "/reactions", params={
        "investigationStatus": "RESOLVED", "transfusionId": first, "category": "FEVER",
        "patientId": patient, "search": "rxn"})
    call("transfusion list", "GET", "/transfusions", params={"patientId": patient})
    call("transfusion filtered", "GET", "/transfusions", params={
        "status": "STOPPED", "patientId": patient, "requestId": two["request"],
        "issueId": two["issue"], "search": "trf", "sortBy": "endedAt:ASC"})


def returns(call, engine, clinic, stock, patient):
    clean = stock.issued(patient)
    partial = stock.issued(patient, quantity=3, fulfilled=2, status="PARTIALLY_FULFILLED")
    reactive = stock.issued(patient, quantity=2, fulfilled=2)
    expired = stock.issued(patient, expires="2026-01-03 00:00:00")
    scrap = stock.issued(patient, status="CANCELLED")
    stopped = stock.issued(patient)
    running = stock.issued(patient)
    bb.one(engine, 'INSERT INTO blood_bank_tests ("tenantId", "unitId", "testType",'
                   ' "resultStatus") VALUES (:t, :u, \'HIV\', \'REACTIVE\')',
           t=clinic["tenant"], u=reactive["unit"])

    for step, issue in (("stopped", stopped), ("running", running)):
        found = call(f"return {step} start", "POST", "/transfusions",
                     json={"issueId": issue["issue"]})["data"]["id"]
        if step == "stopped":
            call("return stop it", "POST", f"/transfusions/{found}/stop",
                 json={"reason": "not needed"})

    for step, body in {
        "types": {"issueId": "x", "reason": "", "condition": 1, "remarks": "r" * 2001},
        "unknown issue": {"issueId": MISSING, "reason": "UNUSED"},
        "bad reason": {"issueId": clean["issue"], "reason": "NOPE"},
        "running": {"issueId": running["issue"], "reason": "UNUSED"},
    }.items():
        call(f"return {step}", "POST", "/returns", json=body)

    ids = {}
    for name, issue in (("clean", clean), ("partial", partial), ("reactive", reactive),
                        ("expired", expired), ("scrap", scrap), ("stopped", stopped)):
        ids[name] = call(f"return create {name}", "POST", "/returns", json={
            "issueId": issue["issue"], "reason": " UNUSED ", "condition": " sealed ",
        })["data"]["id"]
    call("return twice", "POST", "/returns", json={"issueId": clean["issue"],
                                                   "reason": "UNUSED"})

    def evaluate(step, name, **body):
        return call(f"evaluate {step}", "POST", f"/returns/{ids[name]}/evaluate",
                    json={"evaluation": " checked ", **body})

    call("evaluate empty", "POST", f"/returns/{ids['clean']}/evaluate", json={})
    evaluate("bad outcome", "clean", outcome="SHELF")
    evaluate("no disposal reason", "clean", outcome="DISPOSAL_PENDING")
    evaluate("null reason", "clean", outcome="AVAILABLE", disposalReasonCode=None)
    evaluate("bad extras", "clean", outcome="AVAILABLE", supportingFileId="x",
             disposalCategory="c" * 61)
    evaluate("unknown disposal reason", "scrap", outcome="DISPOSAL_PENDING",
             disposalReasonCode="NOPE")
    evaluate("unknown file", "scrap", outcome="DISPOSAL_PENDING", disposalReasonCode="DAMAGED",
             supportingFileId=MISSING)
    evaluate("reactive", "reactive", outcome="AVAILABLE")
    evaluate("reactive quarantine", "reactive", outcome="QUARANTINE")
    evaluate("expired", "expired", outcome="AVAILABLE")
    evaluate("clean", "clean", outcome="AVAILABLE")
    evaluate("clean again", "clean", outcome="QUARANTINE")
    evaluate("scrap", "scrap", outcome="DISPOSAL_PENDING", disposalReasonCode=" DAMAGED ",
             disposalCategory="bag")
    call("evaluate missing", "POST", f"/returns/{MISSING}/evaluate",
         json={"outcome": "AVAILABLE", "evaluation": "checked"})

    call("return get", "GET", f"/returns/{ids['clean']}")
    pair = stock.issued(patient, quantity=2, fulfilled=2)
    other_component, other_unit = stock.component("ISSUED")
    second = bb.one(
        engine, 'INSERT INTO blood_bank_issues ("tenantId", "issueNumber", "requestId",'
                ' "patientId", "componentId", "unitId", "issuedByUserId",'
                ' "authorizedByUserId", status) SELECT "tenantId", \'ISS-PAIR\', "requestId",'
                ' "patientId", :c, :n, "issuedByUserId", "authorizedByUserId", status'
                ' FROM blood_bank_issues WHERE id = :i',
        c=other_component, n=other_unit, i=pair["issue"])
    for step, issue in (("first", pair["issue"]), ("second", second)):
        call(f"return pair {step}", "POST", "/returns",
             json={"issueId": issue, "reason": "UNUSED"})
    for page in (1, 2):
        call(f"return list page {page}", "GET", "/returns", params={
            "requestId": pair["request"], "limit": 1, "page": page,
            "sortBy": "returnNumber:ASC"})
    call("return filtered", "GET", "/returns", params={
        "status": "EVALUATED", "issueId": clean["issue"], "requestId": clean["request"],
        "componentId": clean["component"], "search": "ret"})


def disposals(call, engine, clinic, stock):
    fresh, fresh_unit = stock.component()
    second, _ = stock.component("QUARANTINE")
    third, _ = stock.component("AVAILABLE")
    stale, _ = stock.component("AVAILABLE", expires="2026-01-03 00:00:00")
    held, _ = stock.component("RESERVED")
    whole = stock.unit("REJECTED")
    whole_two = stock.unit("REJECTED")
    parted = stock.unit("REJECTED")
    stock.component("REJECTED", unit=parted)
    released = stock.unit("RELEASED")
    orphan, _ = stock.component("DISPOSAL_PENDING")
    file = bb.one(engine, 'INSERT INTO file_manager_files ("tenantId", name, "storagePath",'
                          ' "mimeType", size) VALUES (:t, \'a.pdf\', :p, \'application/pdf\', 1)',
                  t=clinic["tenant"], p=f"x/{uuid.uuid4().hex}")

    for step, body in {
        "types": {"componentId": "x", "unitId": 2, "reasonCode": "", "category": "c" * 81},
        "neither": {"reasonCode": "DAMAGED"},
        "both": {"reasonCode": "DAMAGED", "componentId": fresh, "unitId": fresh_unit},
        "unknown component": {"reasonCode": "DAMAGED", "componentId": MISSING},
        "unknown unit": {"reasonCode": "DAMAGED", "unitId": MISSING},
        "reserved": {"reasonCode": "DAMAGED", "componentId": held},
        "released unit": {"reasonCode": "DAMAGED", "unitId": released},
        "parted unit": {"reasonCode": "DAMAGED", "unitId": parted},
        "bad reason": {"reasonCode": "NOPE", "componentId": fresh},
        "bad file": {"reasonCode": "DAMAGED", "componentId": fresh,
                     "supportingFileId": MISSING},
    }.items():
        call(f"disposal {step}", "POST", "/disposals", json=body)

    def request(step, who="director", **body):
        return call(f"disposal request {step}", "POST", "/disposals", who=who,
                    json={"reasonCode": " DAMAGED ", **body})["data"]["id"]

    def act(step, disposal, action, who="director", **body):
        kwargs = {"json": body} if body else {}
        call(f"disposal {step}", "POST", f"/disposals/{disposal}/{action}", who=who, **kwargs)

    one = request("one", componentId=fresh, category=" bag ", remarks=" torn ",
                  supportingFileId=file)
    call("disposal duplicate", "POST", "/disposals",
         json={"reasonCode": "DAMAGED", "componentId": fresh})
    act("execute pending", one, "execute")
    act("review", one, "review", who="checker")
    act("review again", one, "review", who="checker")
    act("self approve", one, "approve")
    act("approve long", one, "approve", who="checker", remarks="r" * 2001)
    act("approve", one, "approve", who="checker", remarks=" agreed ")
    act("execute", one, "execute")
    act("execute again", one, "execute")
    act("cancel disposed", one, "cancel")

    two = request("two", componentId=second)
    act("reject short", two, "reject", who="checker", reason="a")
    act("reject", two, "reject", who="checker", reason=" keep it ")

    three = request("three", who="requester", componentId=third)
    act("cancel by stranger", request("four", componentId=second), "cancel", who="requester")
    act("cancel own", three, "cancel", who="requester")

    late = request("stale", componentId=stale)
    act("reject stale", late, "reject", who="checker", reason="not damaged")

    unit_one = request("unit", unitId=whole)
    act("unit approve", unit_one, "approve", who="checker")
    act("unit execute", unit_one, "execute", who="checker")
    unit_two = request("unit two", unitId=whole_two)
    act("unit cancel by approver", unit_two, "cancel", who="checker")
    open_unit = request("unit three", unitId=whole_two)
    act("unit reject", open_unit, "reject", who="checker", reason="retest")

    # No recorded earlier status, so there is nothing to restore.
    lost = bb.one(engine, 'INSERT INTO blood_bank_disposals ("tenantId", "disposalNumber",'
                          ' "componentId", "unitId", "bloodBankId", "bloodGroup",'
                          ' "reasonCode", "previousStatus", "requestedByUserId",'
                          ' "requestedAt") SELECT "tenantId", \'DSP-X\', id, "unitId",'
                          ' "bloodBankId", "bloodGroup", \'DAMAGED\', \'AVAILABLE\', :u,'
                          " '2026-01-04 09:00:00' FROM blood_bank_components WHERE id = :c",
                  c=orphan, u=clinic["users"]["director"])
    act("reject unknown previous", lost, "reject", who="checker", reason="no record")
    for action in ("review", "approve", "execute", "cancel"):
        act(f"{action} missing", MISSING, action)

    call("disposal get", "GET", f"/disposals/{one}")
    call("disposal get unit", "GET", f"/disposals/{unit_one}")
    call("disposal get rejected", "GET", f"/disposals/{two}")
    scoped = {"bloodBankId": stock.bank}
    call("disposal list", "GET", "/disposals", params={
        **scoped, "limit": 4, "page": 2, "sortBy": "disposalNumber:ASC"})
    call("disposal by unit number", "GET", "/disposals", params={
        **scoped, "search": " unit-0", "limit": 2})
    call("disposal by number", "GET", "/disposals", params={**scoped, "search": "dsp-x"})
    call("disposal wildcard", "GET", "/disposals", params={**scoped, "search": "%"})
    call("disposal filtered", "GET", "/disposals", params={
        "status": "DISPOSED", "reasonCode": "DAMAGED", "bloodBankId": stock.bank,
        "bloodGroup": "O+", "requestedFrom": "2026-01-01", "disposedTo": "2099-01-01",
        "sortBy": "disposedAt:DESC"})
    call("disposal old", "GET", "/disposals", params={**scoped, "requestedTo": "2026-01-05T00:00:00"})


def wastage(call, stock):
    component, unit = stock.component()
    other_unit = stock.unit()
    bank = stock.bank
    base = {"reasonCode": "SPILL", "wastedAt": "2026-01-06T09:00:00Z"}
    free = {**base, "bloodBankId": bank, "componentCode": "PRBC", "bloodGroup": "A+"}

    for step, body in {
        "types": {"componentId": 1, "unitId": "x", "bloodBankId": "y", "componentCode": 2,
                  "bloodGroup": "Z", "volumeMl": "lots", "reasonCode": "", "wastedAt": "x",
                  "disposalId": "z", "remarks": 4},
        "range": {**free, "volumeMl": 5001}, "zero": {**free, "volumeMl": 0},
        "future": {**free, "wastedAt": "2099-01-01T00:00:00Z"},
        "unknown component": {**base, "componentId": MISSING},
        "unit mismatch": {**base, "componentId": component, "unitId": other_unit},
        "group mismatch": {**base, "componentId": component, "bloodGroup": "A+"},
        "null bank": {**base, "componentId": component, "bloodBankId": None},
        "unknown unit": {**free, "unitId": MISSING},
        "incomplete": base,
        "unknown bank": {**free, "bloodBankId": MISSING},
        "bad reason": {**free, "reasonCode": "NOPE"},
        "bad component code": {**free, "componentCode": "NOPE"},
        "unknown disposal": {**free, "disposalId": MISSING},
    }.items():
        call(f"wastage {step}", "POST", "/wastage", json=body)

    def record(step, **body):
        return call(f"wastage record {step}", "POST", "/wastage", json=body)["data"]["id"]

    one = record("component", **base, componentId=component, unitId=unit, remarks=" leaked ")
    two = record("unit", **base, unitId=other_unit, componentCode=" PRBC ", volumeMl="120")
    three = record("free", **free)

    call("wastage self approve", "POST", f"/wastage/{one}/approve")
    call("wastage approve", "POST", f"/wastage/{one}/approve", who="checker")
    call("wastage approve again", "POST", f"/wastage/{one}/approve", who="checker")
    call("wastage reject short", "POST", f"/wastage/{two}/reject", who="checker",
         json={"reason": "a"})
    call("wastage reject", "POST", f"/wastage/{two}/reject", who="checker",
         json={"reason": " not spilt "})
    call("wastage reject with remarks", "POST", f"/wastage/{three}/reject", who="checker",
         json={"reason": "duplicate"})
    call("wastage approve missing", "POST", f"/wastage/{MISSING}/approve", who="checker")
    call("wastage get", "GET", f"/wastage/{one}")
    call("wastage list", "GET", "/wastage", params={
        "bloodBankId": bank, "limit": 2, "sortBy": "wastageNumber:ASC"})
    call("wastage filtered", "GET", "/wastage", params={
        "status": "APPROVED", "reasonCode": "SPILL", "bloodBankId": bank, "bloodGroup": "O+",
        "componentCode": "PRBC", "wastedFrom": "2026-01-06",
        "wastedTo": "2026-01-06T09:00:00Z", "search": "wst"})
    call("wastage none", "GET", "/wastage", params={"bloodBankId": bank, "wastedFrom": "2026-01-07"})


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_flow(results):
    status = lambda step: results[step][0]
    assert status("transfusion start") == 201 and status("transfusion complete") == 200
    assert status("reaction report") == 201 and status("reaction resolve") == 200
    assert status("evaluate clean") == 200 and status("evaluate scrap") == 200
    assert status("evaluate reactive") == 409
    assert status("disposal execute") == 201 and status("disposal self approve") == 403
    assert results["disposal reject stale"][1]["data"]["status"] == "REJECTED"
    assert status("wastage approve") == 201 and status("wastage self approve") == 403
    assert not [step for step, (code, _) in results.items() if code >= 500]
    for path in ROUTES:
        for step in (f"isolation {path}", f"isolation {path} filtered"):
            assert results[step][0] == 200 and results[step][1]["data"] == [], step
    assert {code for step, (code, _) in results.items() if step.startswith("foreign ")} == {404}


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as client:
        theirs = run(client, app.state.engine)
    report = differences([s for s in theirs if not s[0].startswith("isolation ")], results)
    assert not report, report

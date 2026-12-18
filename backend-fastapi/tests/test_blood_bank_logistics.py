"""Inventory, expiry (with the hourly job) and transfers, compared with NestJS.

Stock is written straight into the tables: the flows that make it belong to other areas.
"""

import os
import uuid
from datetime import UTC, datetime, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from app.core.blood_bank import db
from tests import blood_bank_support as bb
from tests import scenario
from tests.harness import differences
from tests.test_tax_rates import app, pytestmark  # noqa: F401

# NestJS does not scope these lists to the tenant (nestjs-paginate ignores `where` when it
# is handed a query builder), so every compared list is narrowed to one of the clinic's banks.
MISSING = "00000000-0000-7000-8000-000000000000"


def at(year: int) -> datetime:
    """A whole-second moment as a business column stores it (local wall clock)."""
    return db.to_local(datetime(year, 3, 1, 10, tzinfo=UTC))


FAR, PAST = at(2031), at(2020)


def soon(hours: int) -> datetime:
    """`hours` from now, with milliseconds so it is never compared exactly."""
    return db.to_local(db.now().replace(microsecond=500000) + timedelta(hours=hours, minutes=2))


EXPIRE = 'UPDATE blood_bank_components SET "expiresAt" = :at WHERE id = :i'


def execute(engine, sql, **params):
    with engine.begin() as conn:
        conn.execute(text(sql), params)


def stock(engine, clinic, bank, number, *, status="AVAILABLE", expires=FAR, group="O+",
          code="PRBC", unit_status="PROCESSED", location=None, test_result=None):
    """A component with its donor, assessment, collection and unit: (component id, unit id)."""
    t, user = clinic["tenant"], clinic["users"]["director"]
    if expires in (FAR, PAST):  # distinct expiries, so list order is defined
        expires += timedelta(minutes=int(number[:2]))
    donor = bb.one(engine, 'INSERT INTO blood_bank_donors ("tenantId", "donorNumber",'
                   ' "fullName", "dateOfBirth", gender, "bloodGroup") VALUES (:t, :n, \'Don\','
                   " '1990-01-01', 'MALE', :g)", t=t, n=f"DNR-{number}", g=group)
    assessment = bb.one(engine, 'INSERT INTO blood_bank_donor_assessments ("tenantId",'
                        ' "donorId", "bloodBankId", "assessedByUserId", status) VALUES'
                        " (:t, :d, :b, :u, 'ELIGIBLE')", t=t, d=donor, b=bank, u=user)
    collection = bb.one(engine, 'INSERT INTO blood_bank_collections ("tenantId",'
                        ' "collectionNumber", "donorId", "bloodBankId", "assessmentId",'
                        ' "collectedAt", "bloodGroup", "collectorUserId") VALUES'
                        " (:t, :n, :d, :b, :a, '2026-01-02T03:04:05Z', :g, :u)",
                        t=t, n=f"COL-{number}", d=donor, b=bank, a=assessment, g=group, u=user)
    unit = bb.one(engine, 'INSERT INTO blood_bank_units ("tenantId", "unitNumber", "qrToken",'
                  ' "collectionId", "donorId", "bloodBankId", "bloodGroup", "collectedAt",'
                  " status, version) VALUES (:t, :n, :q, :c, :d, :b, :g,"
                  " '2026-01-02T03:04:05Z', :s, 1)", t=t, n=f"U-{number}", q=uuid.uuid4().hex,
                  c=collection, d=donor, b=bank, g=group, s=unit_status)
    component = bb.one(engine, 'INSERT INTO blood_bank_components ("tenantId",'
                       ' "componentNumber", "qrToken", "unitId", "componentCode", "bloodBankId",'
                       ' "storageLocationId", "bloodGroup", "volumeMl", "collectedAt",'
                       ' "processedAt", "expiresAt", status, version) VALUES (:t, :n, :q, :un,'
                       " :code, :b, :loc, :g, 250, '2026-01-02T03:04:05Z',"
                       " '2026-01-02T05:00:00Z', :exp, :s, 1)", exp=expires, t=t, n=f"C-{number}",
                       q=uuid.uuid4().hex, un=unit, code=code, b=bank, loc=location, g=group,
                       s=status)
    if test_result:
        bb.one(engine, 'INSERT INTO blood_bank_tests ("tenantId", "unitId", "testType",'
               ' "resultStatus") VALUES (:t, :u, \'HIV\', :r)', t=t, u=unit, r=test_result)
    return component, unit


def hold(engine, clinic, component, unit, number, *, expires=None, issue=False):
    """An ACTIVE reservation (and, with `issue`, an ISSUED issue) on a component."""
    t, user = clinic["tenant"], clinic["users"]["director"]
    patient = bb.patient(engine, clinic)
    request = bb.one(engine, 'INSERT INTO blood_bank_requests ("tenantId", "requestNumber",'
                     ' "patientId", "componentCode", "bloodGroup", quantity, priority,'
                     ' "requiredAt", "requestedByUserId") VALUES (:t, :n, :p, \'PRBC\', \'O+\','
                     " 1, 'ROUTINE', now(), :u)", t=t, n=f"REQ-{number}", p=patient, u=user)
    reservation = bb.one(engine, 'INSERT INTO blood_bank_reservations ("tenantId",'
                         ' "reservationNumber", "requestId", "patientId", "componentId",'
                         ' "reservedByUserId", "expiresAt") VALUES (:t, :n, :r, :p, :c, :u,'
                         " :exp)", exp=expires, t=t, n=f"RSV-{number}", r=request, p=patient,
                         c=component, u=user)
    if issue:
        bb.one(engine, 'INSERT INTO blood_bank_issues ("tenantId", "issueNumber", "requestId",'
               ' "patientId", "componentId", "unitId", "issuedByUserId", "authorizedByUserId")'
               " VALUES (:t, :n, :r, :p, :c, :un, :u, :u)", t=t, n=f"ISS-{number}", r=request,
               p=patient, c=component, un=unit, u=user)
    return reservation


def setup(call, engine, clinic):
    source = call("bank source", "POST", "/banks", json={"name": "Source"})["data"]["id"]
    target = call("bank target", "POST", "/banks", json={"name": "Target"})["data"]["id"]
    off = call("bank off", "POST", "/banks", json={"name": "Off"})["data"]["id"]
    call("bank off status", "PATCH", f"/banks/{off}/status", json={"status": "INACTIVE"})

    def area(step, bank, name):
        return call(step, "POST", "/storage-locations",
                    json={"bloodBankId": bank, "level": "AREA", "name": name})["data"]["id"]

    return source, target, off, area("area source", source, "Cold"), \
        area("area target", target, "Warm")


def journal(call, engine, clinic, step):
    """Components, lifecycle events, expiry events, reservations and the audit trail."""
    t = clinic["tenant"]
    queries = {
        "components": 'SELECT "componentNumber", status, "bloodBankId", "storageLocationId",'
                      ' version, "updatedByUserId" FROM blood_bank_components WHERE'
                      ' "tenantId" = :t ORDER BY "componentNumber"',
        "events": 'SELECT c."componentNumber", e."eventType", e."fromStatus", e."toStatus",'
                  ' e."actorUserId", e."refType", e."refId", e.data FROM blood_bank_unit_events e'
                  ' JOIN blood_bank_components c ON c.id = e."componentId" WHERE'
                  ' e."tenantId" = :t ORDER BY c."componentNumber", e."eventType",'
                  ' e."toStatus", e."createdAt"',
        "expiry": 'SELECT c."componentNumber", e."eventType", e."previousStatus",'
                  ' e."newStatus", e."actorUserId", e.reason, e."bloodBankId" FROM'
                  ' blood_bank_expiry_events e JOIN blood_bank_components c ON'
                  ' c.id = e."componentId" WHERE e."tenantId" = :t ORDER BY 1, 2',
        "reservations": 'SELECT "reservationNumber", status, "releaseReason",'
                        ' "releasedAt" IS NULL FROM blood_bank_reservations WHERE'
                        ' "tenantId" = :t ORDER BY 1',
        "items": 'SELECT t."transferNumber", c."componentNumber", i."statusBeforeDispatch",'
                 ' i."receivedAt" IS NULL FROM blood_bank_transfer_items i JOIN'
                 ' blood_bank_transfers t ON t.id = i."transferId" JOIN blood_bank_components c'
                 ' ON c.id = i."componentId" WHERE i."tenantId" = :t ORDER BY 1, 2',
        "audit": 'SELECT action, "actorNamespace", "actorUserId", "entityType", "oldData",'
                 ' "newData" FROM activity_logs WHERE "tenantId" = :t AND "entityType" IN'
                 " ('blood_bank_component', 'blood_bank_transfer', 'blood_bank_expiry_run')"
                 ' ORDER BY "entityType", action, "newData"::text, "oldData"::text',
    }
    for name, sql in queries.items():
        rows = [[str(v) if isinstance(v, uuid.UUID) else v for v in r]
                for r in bb.rows(engine, sql, t=t)]
        rows = call.clean(rows)
        if name == "audit":  # uuid order differs between runs
            rows = sorted(rows, key=repr)
        call.log.append((f"{step} {name}", 0, rows))


def inventory(client, engine):
    clinic, other = bb.seed(engine), bb.seed(engine)
    call = bb.Recorder(client, clinic)
    source, target, _, area, other_area = setup(call, engine, clinic)

    def add(number, **kwargs):
        return stock(engine, clinic, source, number, **kwargs)

    plain, _ = add("01", location=area)
    reserved, unit = add("02", status="RESERVED", group="A+")
    hold(engine, clinic, reserved, unit, "02")
    issued, unit = add("03", status="ISSUED", group="A+", code="FFP")
    hold(engine, clinic, issued, unit, "03", issue=True)
    near, _ = add("04", expires=soon(10))
    quarantined, _ = add("05", status="QUARANTINE", unit_status="RELEASED")
    pending_unit, _ = add("06", status="QUARANTINE", unit_status="TESTING")
    stale, _ = add("07", status="QUARANTINE", expires=PAST)
    reactive, _ = add("08", status="QUARANTINE", test_result="REACTIVE")
    stock(engine, clinic, target, "09_x", group="B-")

    call("list", "GET", "/inventory", params={"bloodBankId": source})
    for step, params in {
        "bank": {"bloodBankId": target}, "code": {"componentCode": "FFP"},
        "group": {"bloodGroup": "A+"}, "status": {"status": "QUARANTINE"},
        "dates": {"expiresFrom": "2020-03-01", "expiresTo": "2020-03-01"},
        "datetimes": {"expiresFrom": "2031-03-01T10:01:00Z",
                      "expiresTo": "2031-03-01T10:02:00Z"},
        "near unset": {"nearExpiry": "true"}, "near false": {"nearExpiry": "false"},
        "search number": {"search": "c-0"}, "search unit": {"search": " U-05"},
        "search wildcard": {"search": "9_x"}, "search none": {"search": "%"},
        "search blank": {"search": ""},
        "sort": {"sortBy": "componentNumber:DESC", "limit": 3, "page": 2},
        "sort unknown": {"sortBy": "volumeMl:DESC", "limit": 1},
        "bad": {"nearExpiry": "yes", "status": "X", "bloodGroup": "Z", "bloodBankId": "1",
                "expiresFrom": "soon", "page": 0, "limit": 101, "search": "s" * 61},
        "unknown": {"filter.status": "AVAILABLE"},
    }.items():
        call(f"list {step}", "GET", "/inventory", params={"bloodBankId": source, **params})
    call("summary", "GET", "/inventory/summary")
    call("summary bank", "GET", "/inventory/summary", params={"bloodBankId": target})
    call("summary unknown", "GET", "/inventory/summary", params={"status": "AVAILABLE"})
    for step, key in {"plain": plain, "reserved": reserved, "issued": issued,
                      "missing": MISSING, "bad": "nope"}.items():
        call(f"get {step}", "GET", f"/inventory/{key}")
    call("get other clinic", "GET", f"/inventory/{plain}",
         who=scenario.headers(other, "director"))
    call("list nobody", "GET", "/inventory", who="nobody")
    call("quarantine nobody", "POST", f"/inventory/{plain}/quarantine", who="nobody",
         json={"reason": "why not"})

    call("setting near", "PUT", "/settings", json={"nearExpiryHours": 24})
    call("list near", "GET", "/inventory",
         params={"nearExpiry": "true", "bloodBankId": source})

    for step, body in {"empty": {}, "short": {"reason": "  ab "}, "type": {"reason": 5},
                       "extra": {"reason": "fine", "x": 1}}.items():
        call(f"quarantine {step}", "POST", f"/inventory/{plain}/quarantine", json=body)
    call("quarantine bad id", "POST", "/inventory/nope/quarantine", json={})
    call("quarantine bad id only", "POST", "/inventory/nope/quarantine", json={"reason": "leak"})
    call("location bad id", "PATCH", "/inventory/nope/location", json={})
    call("quarantine missing", "POST", f"/inventory/{MISSING}/quarantine",
         json={"reason": "leak"})
    call("quarantine", "POST", f"/inventory/{plain}/quarantine", json={"reason": " Leaking "})
    call("quarantine again", "POST", f"/inventory/{plain}/quarantine", json={"reason": "again"})
    for step, key in {"ok": plain, "again": plain, "released unit": quarantined,
                      "pending unit": pending_unit, "expired": stale, "reactive": reactive,
                      "missing": MISSING}.items():
        call(f"release {step}", "POST", f"/inventory/{key}/release-quarantine")

    for step, body in {"empty": {}, "bad": {"storageLocationId": "x"},
                       "extra": {"storageLocationId": None, "y": 1},
                       "other bank": {"storageLocationId": other_area},
                       "clear": {"storageLocationId": None},
                       "set": {"storageLocationId": area},
                       "same": {"storageLocationId": area}}.items():
        call(f"location {step}", "PATCH", f"/inventory/{plain}/location", json=body)
    call("location issued", "PATCH", f"/inventory/{issued}/location",
         json={"storageLocationId": None})
    journal(call, engine, clinic, "inventory")
    return call.log


def transfers(client, engine):
    clinic, other = bb.seed(engine), bb.seed(engine)
    call = bb.Recorder(client, clinic)
    source, target, off, area, other_area = setup(call, engine, clinic)
    call("reason", "POST", "/masters", json={"type": "TRANSFER_REASON", "name": "Shortage"})

    def add(number, bank=source, **kwargs):
        return stock(engine, clinic, bank, number, **kwargs)[0]

    a, b, c, d, e = (add(n) for n in ("01", "02", "03", "04", "05"))
    for name, value in zip("abcde", (a, b, c, d, e)):
        call.alias(value, f"component-{name}")
    held = add("06", status="RESERVED")
    elsewhere = add("07", bank=target)
    stale = add("08", expires=PAST)
    ends = {"sourceBloodBankId": source, "destinationBloodBankId": target}

    def create(step, ids, **extra):
        return call(step, "POST", "/transfers", json={**ends, "componentIds": ids, **extra})

    for step, body in {
        "empty": {}, "types": {"sourceBloodBankId": 1, "destinationBloodBankId": "x",
                               "componentIds": "no", "reason": 2, "remarks": "r" * 2001},
        "no items": {**ends, "componentIds": []},
        "duplicate items": {**ends, "componentIds": [a, a]},
        "bad items": {**ends, "componentIds": ["x"]},
        "many": {**ends, "componentIds": [str(uuid.uuid4()) for _ in range(101)]},
        "same bank": {**ends, "destinationBloodBankId": source, "componentIds": [a]},
        "unknown bank": {**ends, "destinationBloodBankId": MISSING, "componentIds": [a]},
        "inactive bank": {**ends, "destinationBloodBankId": off, "componentIds": [a]},
        "bad reason": {**ends, "componentIds": [a], "reason": "NOPE"},
        "missing component": {**ends, "componentIds": [a, MISSING]},
        "reserved": {**ends, "componentIds": [held]},
        "wrong bank": {**ends, "componentIds": [elsewhere]},
        "expired": {**ends, "componentIds": [stale]},
    }.items():
        call(f"create {step}", "POST", "/transfers", json=body)

    first = create("create", [a, b], reason=" SHORTAGE ", remarks=" box ")["data"]["id"]
    call.alias(first, "first")
    call("get", "GET", f"/transfers/{first}")
    call("get missing", "GET", f"/transfers/{MISSING}")
    call("get bad", "GET", "/transfers/nope")
    call("get other clinic", "GET", f"/transfers/{first}",
         who=scenario.headers(other, "director"))
    call("create nobody", "POST", "/transfers", who="nobody", json={})

    for step, body in {
        "empty": {}, "same bank": {"destinationBloodBankId": source},
        "inactive": {"destinationBloodBankId": off}, "no items": {"componentIds": []},
        "reserved": {"componentIds": [held]}, "extra": {"sourceBloodBankId": source},
        "null reason": {"reason": None}, "blank reason": {"reason": " "},
        "nulls": {"remarks": None, "componentIds": None, "destinationBloodBankId": None},
        "replace": {"componentIds": [b, c], "remarks": "two"},
    }.items():
        call(f"update {step}", "PATCH", f"/transfers/{first}", json=body)

    call("update bad id", "PATCH", "/transfers/nope", json={"remarks": 5})
    call("approve bad id", "POST", "/transfers/nope/approve", json={"remarks": 5})
    second = create("create second", [c, d])["data"]["id"]
    call("approve draft", "POST", f"/transfers/{first}/approve", json={})
    call("dispatch draft", "POST", f"/transfers/{first}/dispatch")
    call("request", "POST", f"/transfers/{first}/request")
    call("request again", "POST", f"/transfers/{first}/request")
    call("update requested", "PATCH", f"/transfers/{first}", json={"remarks": "late"})
    call("request claimed", "POST", f"/transfers/{second}/request")
    create("create claimed", [b])
    call("approve long", "POST", f"/transfers/{first}/approve", json={"remarks": "r" * 2001})
    call("approve", "POST", f"/transfers/{first}/approve", json={"remarks": " ok "})
    call("receive approved", "POST", f"/transfers/{first}/receive", json={})
    call("dispatch", "POST", f"/transfers/{first}/dispatch")
    call("cancel dispatched", "POST", f"/transfers/{first}/cancel")
    call("in transit", "POST", f"/transfers/{first}/in-transit")
    call("in transit again", "POST", f"/transfers/{first}/in-transit")
    for step, body in {
        "types": {"storageLocationId": "x", "items": "y"},
        "nested": {"items": [{"componentId": "x", "accept": "yes", "z": 1}]},
        "not objects": {"items": [1]},
        "twice": {"items": [{"componentId": b, "accept": True}] * 2},
        "stranger": {"items": [{"componentId": d, "accept": True}]},
        "location": {"storageLocationId": area},
    }.items():
        call(f"receive {step}", "POST", f"/transfers/{first}/receive", json=body)
    call("receive", "POST", f"/transfers/{first}/receive", json={
        "storageLocationId": other_area, "items": [{"componentId": c, "accept": False}]})
    call("receive again", "POST", f"/transfers/{first}/receive", json={})

    # reject: requested, and in flight with one bag that expired on the way
    third = create("create third", [d, e])["data"]["id"]
    call("reject draft", "POST", f"/transfers/{third}/reject", json={"reason": "no need"})
    call("request third", "POST", f"/transfers/{third}/request")
    call("reject short", "POST", f"/transfers/{third}/reject", json={"reason": " x "})
    call("approve third", "POST", f"/transfers/{third}/approve", json={})
    call("dispatch third", "POST", f"/transfers/{third}/dispatch")
    execute(engine, EXPIRE, at=PAST, i=e)
    call("reject in flight", "POST", f"/transfers/{third}/reject",
         json={"reason": "Box damaged"})

    # receive with a bag that expired on the way
    fourth = create("create fourth", [elsewhere], sourceBloodBankId=target,
                    destinationBloodBankId=source)["data"]["id"]
    call("request fourth", "POST", f"/transfers/{fourth}/request")
    call("approve fourth", "POST", f"/transfers/{fourth}/approve", json={})
    call("dispatch fourth", "POST", f"/transfers/{fourth}/dispatch")
    execute(engine, EXPIRE, at=PAST, i=elsewhere)
    call("receive expired", "POST", f"/transfers/{fourth}/receive", json={})

    fifth = create("create fifth", [d])["data"]["id"]
    call("cancel draft", "POST", f"/transfers/{fifth}/cancel")
    call("cancel again", "POST", f"/transfers/{fifth}/cancel")
    call("dispatch stale", "POST", f"/transfers/{second}/dispatch")

    call("list", "GET", "/transfers", params={"sourceBloodBankId": source})
    for step, params in {
        "status": {"status": "RECEIVED"}, "source": {"sourceBloodBankId": target},
        "destination": {"destinationBloodBankId": target, "sortBy": "transferNumber:ASC"},
        "search": {"search": " 000002"}, "range": {"from": "2020-01-01", "to": "2099-01-01"},
        "past": {"to": "2020-01-01"}, "page": {"limit": 2, "page": 2},
        "bad": {"status": "X", "from": "y", "sourceBloodBankId": "z", "limit": "a"},
        "unknown": {"x": 1},
    }.items():
        call(f"list {step}", "GET", "/transfers",
             params={"sourceBloodBankId": source, **params})
    journal(call, engine, clinic, "transfers")
    return call.log


def expiry(client, engine):
    clinic = bb.seed(engine)
    call = bb.Recorder(client, clinic)
    source, target, *_ = setup(call, engine, clinic)

    def add(number, bank=source, **kwargs):
        return stock(engine, clinic, bank, number, **kwargs)

    near, _ = add("01", expires=soon(10))
    add("02", status="QUARANTINE", expires=soon(48), group="A+")
    add("03", bank=target, expires=soon(500), code="FFP")
    add("04", expires=PAST)
    reserved, unit = add("05", status="RESERVED", expires=PAST)
    hold(engine, clinic, reserved, unit, "05")
    lapsed, unit = add("06", status="RESERVED", expires=FAR)
    hold(engine, clinic, lapsed, unit, "06", expires=PAST)
    holding, unit = add("07", status="RESERVED", expires=soon(20))
    hold(engine, clinic, holding, unit, "07", expires=FAR)
    add("08", status="REJECTED", expires=at(2030))
    disposing, unit = add("09", status="EXPIRED", expires=at(2019))
    bb.one(engine, 'INSERT INTO blood_bank_disposals ("tenantId", "disposalNumber", "unitId",'
           ' "componentId", "bloodBankId", "bloodGroup", "reasonCode", "previousStatus",'
           ' "requestedByUserId") VALUES (:t, \'DSP-1\', :un, :c, :b, \'O+\', \'X\','
           " 'EXPIRED', :u)", t=clinic["tenant"], un=unit, c=disposing, b=source,
           u=clinic["users"]["director"])
    add("10", status="ISSUED", expires=PAST)

    call("near unset", "GET", "/expiry/near")
    call("near unset limit", "GET", "/expiry/near", params={"limit": 5, "page": 3})
    call("run nobody", "POST", "/expiry/run", who="nobody")
    call("run unset", "POST", "/expiry/run")
    call("setting near", "PUT", "/settings", json={"nearExpiryHours": 72})
    call("run", "POST", "/expiry/run")
    call("run again", "POST", "/expiry/run")
    for path in ("near", "expired", "disposal-queue", "events"):
        for name, bank in (("source", source), ("target", target)):
            call(f"{path} list {name}", "GET", f"/expiry/{path}",
                 params={"bloodBankId": bank,
                         **({"sortBy": "eventType:ASC"} if path == "events" else {})})
    for step, path, params in (
        ("near bank", "near", {"bloodBankId": target}),
        ("near group", "near", {"bloodGroup": "A+", "componentCode": "PRBC"}),
        ("near search", "near", {"search": "c-01"}),
        ("near sort", "near", {"sortBy": "componentNumber:DESC", "limit": 2}),
        ("expired search", "expired", {"search": "05", "page": 1}),
        ("queue bank", "disposal-queue", {"bloodBankId": source, "limit": 2, "page": 2}),
        ("events type", "events", {"eventType": "EXPIRED", "sortBy": "expiresAt:ASC"}),
        ("events bank", "events", {"bloodBankId": target}),
        ("events range", "events", {"from": "2020-01-01", "to": "2099-01-01",
                                    "sortBy": "eventType:ASC"}),
        ("events past", "events", {"to": "2020-01-01"}),
        ("bad", "near", {"bloodBankId": "x", "bloodGroup": "Q", "componentCode": "c" * 61,
                         "search": "s" * 81, "limit": 0}),
        ("events bad", "events", {"eventType": "X", "from": "n", "extra": 1}),
    ):
        call(step, "GET", f"/expiry/{path}", params={"bloodBankId": source, **params})
    journal(call, engine, clinic, "expiry")
    return call.log


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
@pytest.mark.parametrize("scenario_run", [inventory, transfers, expiry])
def test_matches_nestjs(app, scenario_run):
    client = TestClient(app, raise_server_exceptions=False)
    ours = {s: (code, body) for s, code, body in scenario_run(client, app.state.engine)}
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=60) as nest:
        theirs = scenario_run(nest, app.state.engine)
    assert len(theirs) == len(ours)
    found = differences(theirs, ours)
    assert not found, found


def test_hourly_job(app, monkeypatch):
    """The job for one clinic (never `run_tick` itself here: the database is shared)."""
    from app.modules.blood_bank_expiry.service import blood_bank_expiry_scheduler_service as scheduler
    from app.modules.blood_bank_expiry.service import blood_bank_expiry_service as service

    engine = app.state.engine
    clinic = bb.seed(engine)
    call = bb.Recorder(TestClient(app), clinic)
    source, *_ = setup(call, engine, clinic)
    call("settings", "PUT", "/settings",
         json={"nearExpiryHours": 24, "criticalStockThreshold": 1})
    stock(engine, clinic, source, "01", expires=soon(5))
    stock(engine, clinic, source, "02", expires=PAST)
    t = clinic["tenant"]

    def tick():
        monkeypatch.setattr(scheduler, "_tenants", lambda conn: [t])
        scheduler.run_tick(engine)

    monkeypatch.setenv("BLOOD_BANK_SCHEDULER_ENABLED", "false")
    tick()
    assert not bb.rows(engine, 'SELECT 1 FROM blood_bank_expiry_events WHERE "tenantId" = :t',
                       t=t)
    monkeypatch.delenv("BLOOD_BANK_SCHEDULER_ENABLED")
    tick()
    tick()
    events = bb.rows(engine, 'SELECT "eventType", "actorUserId" FROM blood_bank_expiry_events'
                             ' WHERE "tenantId" = :t ORDER BY 1', t=t)
    assert events == [["EXPIRED", None], ["NEAR_EXPIRY", None]]
    audit = bb.rows(engine, 'SELECT "actorNamespace", "actorUserId"::text, "newData" FROM'
                            ' activity_logs WHERE "tenantId" = :t AND "entityType" ='
                            " 'blood_bank_expiry_run'", t=t)
    assert audit == [["system", service.SYSTEM_ACTOR_ID,
                      {"nearExpiry": 1, "expired": 1, "reservationsReleased": 0, "failed": 0}]]
    alerts = bb.rows(engine, 'SELECT "entityId", title, message, type FROM notifications WHERE'
                             ' "tenantId" = :t AND "userId" = :u ORDER BY 1',
                     t=t, u=clinic["users"]["director"])
    assert [a[0] for a in alerts] == [f"{t}:critical-stock", f"{t}:expired", f"{t}:near-expiry"]
    assert alerts[0][1] == "Critical blood stock: 7 group(s)"
    assert alerts[0][2].startswith("Available units below 1: A+ (0), A- (0), ")
    assert alerts[1][1:] == ["Expired blood components: 1",
                             "1 expired blood component(s) are awaiting disposal.", "error"]
    assert alerts[2][2] == "1 blood component(s) expire within 24 hour(s)."
    with engine.connect() as conn:
        monkeypatch.undo()
        assert t in scheduler._tenants(conn)


def test_lists_stay_inside_the_tenant(app):
    engine = app.state.engine
    client = TestClient(app)
    mine, other = bb.seed(engine), bb.seed(engine)
    call = bb.Recorder(client, mine)
    source, target, *_ = setup(call, engine, mine)
    component, _ = stock(engine, mine, source, "01", expires=PAST, status="EXPIRED")
    live, _ = stock(engine, mine, source, "02")
    draft = call("draft", "POST", "/transfers", json={
        "sourceBloodBankId": source, "destinationBloodBankId": target, "componentIds": [live]})
    assert draft["statusCode"] == 200
    call("run", "POST", "/expiry/run")
    headers = scenario.headers(other, "director")
    call("setting", "PUT", "/settings", who=headers, json={"nearExpiryHours": 1000000})
    for path in ("/inventory", "/expiry/near", "/expiry/expired", "/expiry/events",
                 "/expiry/disposal-queue", "/transfers"):
        body = call(f"other {path}", "GET", path, who=headers)
        assert body["data"] == [] and body["meta"]["totalItems"] == 0, path
    assert [r["id"] for r in call("mine", "GET", "/expiry/disposal-queue")["data"]] == [component]

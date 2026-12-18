"""Internal supply (requisitions, dispatch notes, godowns): FastAPI against NestJS."""

import os
import re
import uuid
from datetime import date, timedelta

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.harness import differences
from tests.pharmacy_support import Recorder, clinic as make_clinic, insert, medicine as add_medicine
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

BASE = "/api/v1/pharmacy/supply"


def _query(engine, sql, **params):
    with engine.begin() as c:
        result = c.execute(text(sql), params)
        return [dict(r) for r in result.mappings()] if result.returns_rows else []


_PARTS = re.compile("(Para|Amox) \u00d7 (\\d+), (Para|Amox) \u00d7 (\\d+)")


def _ordered(value, names):
    """Document lines have no ORDER BY in NestJS, so nothing that follows their order is compared:
    lines and the movements posted line by line are sorted, and movement numbers are dropped."""
    if isinstance(value, dict):
        return {k: "<code>" if k == "code" and str(v).startswith("STK-") else _ordered(v, names)
                for k, v in value.items()}
    if isinstance(value, list):
        found = [_ordered(v, names) for v in value]
        first = found[0] if found and isinstance(found[0], dict) else {}
        if "medicineName" in first or "medicineId" in first or "referenceCode" in first and "w" in first:
            found.sort(key=lambda i: [str(names.get(i.get(k), i.get(k))) for k in (
                "referenceCode", "reason", "medicineName", "medicineId", "batchNo", "quantity",
                "requestedQty")])
        return found
    if isinstance(value, str):
        return _PARTS.sub(lambda m: " , ".join(sorted((f"{m[1]} {m[2]}", f"{m[3]} {m[4]}"))), value)
    return value


def run(client, engine):
    clinic = make_clinic(engine)
    other = make_clinic(engine)
    t, main, north = clinic["tenant"], clinic["branch"], clinic["north"]
    today = date.today()

    def place(table, name, **values):
        return insert(engine, table, tenantId=t, name=name, code=name[:8].upper(), **values)

    godown = place("pharmacy_warehouses", "Central", isDefault=True, branchId=main)
    north_godown = place("pharmacy_warehouses", "North Store", branchId=north)
    hub = place("pharmacy_locations", "Hub", branchId=main, stockMode="hub")
    fed = place("pharmacy_locations", "Fed Main", branchId=main, stockMode="fed",
                warehouseId=godown)
    fed_north = place("pharmacy_locations", "Fed North", branchId=north, stockMode="fed",
                      warehouseId=north_godown)
    spoke = place("pharmacy_locations", "Spoke", branchId=main, stockMode="fed",
                  parentPharmacyId=hub)
    solo = place("pharmacy_locations", "Solo", branchId=main, stockMode="independent")
    insert(engine, "pharmacy_gst_profiles", tenantId=t, legalName="Legal", tradeName="Trade",
           addressLine="1 Road", drugLicense20="DL20")
    para = add_medicine(engine, t, "Para", "PA1", minStockLevel=5, reorderLevel=20,
                        maxStockLevel=100, unitsPerPurchaseUnit=10, salesUnitLabel="tab")
    amox = add_medicine(engine, t, "Amox", "AM1", minStockLevel=5, reorderLevel=8)
    gone = add_medicine(engine, t, "Gone", "GO1", isActive=False)
    empty = add_medicine(engine, t, "Empty", "EM1")

    def batch(medicine, number, days, qty, cost, warehouse=godown, pharmacy=None, **values):
        found = insert(engine, "pharmacy_medicine_batches", tenantId=t, medicineId=medicine,
                       batchNo=number, expiryDate=(today + timedelta(days)).isoformat(),
                       stockQty=qty, purchasePrice=cost, **values)
        kind = "pharmacy" if pharmacy else "warehouse"
        insert(engine, "pharmacy_stock_balances", tenantId=t, medicineId=medicine, batchId=found,
               locationType=kind, stockQty=qty,
               **({"pharmacyId": pharmacy} if pharmacy else {"warehouseId": warehouse}))
        return found

    early = batch(para, "P-EARLY", 60, 30, 2.5)
    late = batch(para, "P-LATE", 400, 200, 3)
    dead = batch(para, "P-DEAD", -5, 4, 1)
    amox_batch = batch(amox, "A-1", 500, 50, 7.25)
    north_batch = batch(amox, "A-N", 300, 20, 6, warehouse=north_godown)
    at_fed = batch(para, "P-FED", 200, 3, 2, pharmacy=fed)

    seeded = {godown: "godown", north_godown: "northGodown", hub: "hub", fed: "fed",
              fed_north: "fedNorth", spoke: "spoke", solo: "solo", para: "para", amox: "amox",
              gone: "gone", empty: "empty", early: "early", late: "late", dead: "dead",
              amox_batch: "amoxBatch", north_batch: "northBatch", at_fed: "atFed"}
    call = Recorder(client, BASE, clinic, names={k: f"<{v}>" for k, v in seeded.items()})
    nothing = str(uuid.uuid4())
    foreign = scenario.headers(other, "director")

    def line(medicine, qty, **extra):
        return {"medicineId": medicine, "requestedQty": qty, **extra}

    def state(step):
        call.note(f"{step} balances", _query(
            engine, 'SELECT "locationType"::text AS kind, "warehouseId"::text AS w,'
                    ' "pharmacyId"::text AS p, "batchId"::text AS b, "stockQty" AS q FROM'
                    ' pharmacy_stock_balances WHERE "tenantId" = :t'
                    ' ORDER BY "createdAt", "batchId"', t=t))
        call.note(f"{step} medicines", _query(
            engine, 'SELECT code, "stockQty", status::text AS status, "batchNo",'
                    ' "expiryDate"::text AS e FROM pharmacy_medicines WHERE "tenantId" = :t'
                    ' ORDER BY code', t=t))

    # Supply is off until the clinic turns warehouse management on.
    call("off sources", "GET", "/sources")
    call("off create", "POST", "/requisitions", json={"pharmacyId": fed, "items": [line(para, 1)]})
    call("off dashboard", "GET", f"/dashboard?warehouseId={godown}")
    call("off dispatch", "POST", "/dispatch-notes", json={})
    call("off suggest", "POST", "/requisitions/suggest", json={"pharmacyId": fed})

    def mode(value):
        _query(engine, 'UPDATE pharmacy_pos_settings SET "enableMultiplePharmacies" = true,'
                       ' "warehouseManagementEnabled" = true, "warehouseMode" = :m'
                       ' WHERE "tenantId" = :t', m=value, t=t)

    mode("godown")
    call("sources", "GET", "/sources")
    call("sources clerk", "GET", "/sources", who="clerk")
    call("sources none", "GET", "/sources", who="nobody")
    call("sources query", "GET", "/sources?x=1")

    call("create empty", "POST", "/requisitions", json={})
    call("create bad", "POST", "/requisitions", json={
        "pharmacyId": "x", "sourceWarehouseId": 3, "submit": "yes", "requiredBy": "soon",
        "notes": 5, "items": [{"medicineId": "y", "requestedQty": 0.5, "notes": "n" * 501}],
        "extra": 1})
    call("create no items", "POST", "/requisitions", json={"pharmacyId": fed, "items": []})
    call("create many", "POST", "/requisitions",
         json={"pharmacyId": fed, "items": [line(para, 1)] * 201})
    call("create items string", "POST", "/requisitions", json={"pharmacyId": fed, "items": "a"})
    call("create solo", "POST", "/requisitions", json={"pharmacyId": solo, "items": [line(para, 1)]})
    call("create missing", "POST", "/requisitions",
         json={"pharmacyId": nothing, "items": [line(para, 1)]})
    call("create inactive medicine", "POST", "/requisitions",
         json={"pharmacyId": fed, "items": [line(gone, 1)]})
    call("create wrong godown", "POST", "/requisitions", json={
        "pharmacyId": fed, "sourceWarehouseId": north_godown, "items": [line(para, 1)]})
    call("create clerk elsewhere", "POST", "/requisitions", who="clerk",
         json={"pharmacyId": fed, "items": [line(para, 1)]})
    call("create foreign", "POST", "/requisitions", who=foreign,
         json={"pharmacyId": fed, "items": [line(para, 1)]})
    call("create none", "POST", "/requisitions", who="nobody", json={})
    draft = call("create draft", "POST", "/requisitions", who="clerk", json={
        "pharmacyId": fed_north, "items": [line(amox, "2", notes=" a "), line(amox, 3, notes="b")],
        "notes": "  keep  ", "requiredBy": "2030-05-01"})["data"]["id"]
    req = call("create submitted", "POST", "/requisitions", who="checker", json={
        "pharmacyId": fed, "submit": True, "sourceWarehouseId": godown,
        "items": [line(para, 50), line(amox, 10)]})["data"]
    req_id = req["id"]
    items = {i["medicineName"]: i["id"] for i in req["items"]}

    call("list", "GET", "/requisitions")
    call("list status", "GET", "/requisitions?status=Draft")
    call("list filters", "GET",
         f"/requisitions?pharmacyId={fed}&sourceWarehouseId={godown}&sourcePharmacyId={hub}")
    call("list branch", "GET", f"/requisitions?branchId={north}")
    call("list clerk", "GET", "/requisitions", who="clerk")
    call("list clerk branch", "GET", f"/requisitions?branchId={main}", who="clerk")
    call("list bad", "GET", "/requisitions?status=x&pharmacyId=2&nope=1")
    call("list foreign", "GET", "/requisitions", who=foreign)
    call("get", "GET", f"/requisitions/{req_id}")
    call("get clerk", "GET", f"/requisitions/{req_id}", who="clerk")
    call("get own clerk", "GET", f"/requisitions/{draft}", who="clerk")
    call("get foreign", "GET", f"/requisitions/{req_id}", who=foreign)
    call("get bad id", "GET", "/requisitions/abc")

    call("update bad id and body", "PUT", "/requisitions/abc", json={})
    call("update", "PUT", f"/requisitions/{draft}", who="clerk",
         json={"items": [line(amox, 4)], "notes": "", "requiredBy": "2030-06-01"})
    call("update pharmacy field", "PUT", f"/requisitions/{draft}",
         json={"items": [line(amox, 4)], "pharmacyId": fed})
    call("update submitted", "PUT", f"/requisitions/{req_id}", json={"items": [line(amox, 4)]})
    call("update missing", "PUT", f"/requisitions/{nothing}", json={"items": [line(amox, 4)]})
    call("approve draft", "POST", f"/requisitions/{draft}/approve", json={})
    call("submit", "POST", f"/requisitions/{draft}/submit", who="clerk")
    call("submit again", "POST", f"/requisitions/{draft}/submit")
    call("submit foreign", "POST", f"/requisitions/{draft}/submit", who=foreign)

    call("approve bad", "POST", f"/requisitions/{req_id}/approve",
         json={"items": [{"itemId": "a", "approvedQty": -1}]})
    call("approve other line", "POST", f"/requisitions/{req_id}/approve",
         json={"items": [{"itemId": nothing, "approvedQty": 1}]})
    call("approve over", "POST", f"/requisitions/{req_id}/approve",
         json={"items": [{"itemId": items["Para"], "approvedQty": 51}]})
    call("approve clerk", "POST", f"/requisitions/{req_id}/approve", who="clerk", json={})
    call("approve", "POST", f"/requisitions/{req_id}/approve",
         json={"items": [{"itemId": items["Para"], "approvedQty": 40}]})
    call("approve again", "POST", f"/requisitions/{req_id}/approve", json={})

    path = "/dispatch-notes"
    call("dispatch empty", "POST", path, json={})
    call("dispatch bad", "POST", path, json={
        "requisitionId": 1, "kind": "gift", "items": [{"medicineId": "q", "quantity": 0,
                                                       "batchId": 2}], "notes": 4, "x": 1})
    call("dispatch draft", "POST", path, json={"requisitionId": draft})
    call("dispatch return requisition", "POST", path,
         json={"requisitionId": req_id, "kind": "return"})
    call("dispatch missing requisition", "POST", path, json={"requisitionId": nothing})
    call("dispatch off requisition", "POST", path,
         json={"requisitionId": req_id, "items": [{"medicineId": empty, "quantity": 1}]})
    call("dispatch too much", "POST", path,
         json={"requisitionId": req_id, "items": [{"medicineId": para, "quantity": 41}]})
    call("dispatch clerk", "POST", path, who="clerk",
         json={"requisitionId": req_id, "items": [{"medicineId": para, "quantity": 1}]})
    call("dispatch skip fefo", "POST", path, json={
        "requisitionId": req_id,
        "items": [{"medicineId": para, "quantity": 1, "batchId": late}]})
    call("dispatch expired batch", "POST", path, json={
        "requisitionId": req_id,
        "items": [{"medicineId": para, "quantity": 1, "batchId": dead}]})
    call("dispatch wrong batch", "POST", path, json={
        "requisitionId": req_id,
        "items": [{"medicineId": para, "quantity": 1, "batchId": amox_batch}]})
    call("dispatch short batch", "POST", path, json={
        "requisitionId": req_id,
        "items": [{"medicineId": para, "quantity": 35, "batchId": early}]})
    first = call("dispatch part", "POST", path, json={
        "requisitionId": req_id, "notes": " van ",
        "items": [{"medicineId": para, "quantity": 35, "requisitionItemId": items["Para"]}]})
    first_id = first["data"]["id"]
    state("after part")
    call("cancel req in transit", "POST", f"/requisitions/{req_id}/cancel",
         json={"reason": "no"})
    # Named lines: with none, the order follows an unordered read of the requisition.
    second = call("dispatch rest", "POST", path, json={"requisitionId": req_id, "items": [
        {"medicineId": para, "quantity": 5}, {"medicineId": amox, "quantity": 10}]})["data"]["id"]
    call("dispatch nothing owed", "POST", path, json={"requisitionId": req_id})

    call("notes", "GET", path)
    call("notes filtered", "GET",
         f"{path}?status=In Transit&warehouseId={godown}&pharmacyId={fed}&requisitionId={req_id}")
    call("notes branch", "GET", f"{path}?branchId={north}")
    call("notes clerk", "GET", path, who="clerk")
    call("notes bad", "GET", f"{path}?status=x&warehouseId=1")
    call("note", "GET", f"{path}/{first_id}")
    call("note clerk", "GET", f"{path}/{first_id}", who="clerk")
    call("note foreign", "GET", f"{path}/{first_id}", who=foreign)
    call("note bad", "GET", f"{path}/zz")
    call("challan", "GET", f"{path}/{first_id}/challan")
    call("challan missing", "GET", f"{path}/{nothing}/challan")

    note = client.get(f"{BASE}{path}/{first_id}",
                      headers=scenario.headers(clinic, "director")).json()["data"]
    by_batch = {i["batchNo"]: i["id"] for i in note["items"]}
    receive = f"{path}/{first_id}/receive"
    call("receive bad", "POST", receive,
         json={"items": [{"itemId": 1, "receivedQty": -1, "discrepancyNote": 5}]})
    call("receive other line", "POST", receive,
         json={"items": [{"itemId": nothing, "receivedQty": 1}]})
    call("receive over", "POST", receive,
         json={"items": [{"itemId": by_batch["P-EARLY"], "receivedQty": 31}]})
    call("receive short silent", "POST", receive,
         json={"items": [{"itemId": by_batch["P-EARLY"], "receivedQty": 25}]})
    call("receive clerk", "POST", receive, who="clerk", json={})
    call("receive", "POST", receive, who="checker", json={
        "items": [{"itemId": by_batch["P-EARLY"], "receivedQty": 25, "discrepancyNote": "broken"}]})
    state("after receive")
    call("receive again", "POST", receive, json={})
    call("cancel received", "POST", f"{path}/{first_id}/cancel", json={"reason": "r"})
    call("cancel blank", "POST", f"{path}/{second}/cancel", json={"reason": "  "})
    call("cancel bad", "POST", f"{path}/q/cancel", json={})
    call("cancel clerk", "POST", f"{path}/{second}/cancel", who="clerk", json={"reason": "r"})
    call("cancel note", "POST", f"{path}/{second}/cancel", who="checker",
         json={"reason": " wrong van "})
    call("requisition after cancel", "GET", f"/requisitions/{req_id}")
    state("after cancel")

    push = {"destinationPharmacyId": fed, "items": [{"medicineId": amox, "quantity": 5}]}
    call("push no items", "POST", path, json={"sourceWarehouseId": godown})
    call("push two sources", "POST", path,
         json={**push, "sourceWarehouseId": godown, "sourcePharmacyId": hub})
    call("push no destination", "POST", path,
         json={"sourceWarehouseId": godown, "items": push["items"]})
    call("push not supplied", "POST", path, json={**push, "sourceWarehouseId": north_godown})
    call("push from fed", "POST", path, json={**push, "sourcePharmacyId": solo})
    call("push inactive medicine", "POST", path, json={
        **push, "sourceWarehouseId": godown, "items": [{"medicineId": gone, "quantity": 1}]})
    call("push no batches", "POST", path, json={
        **push, "sourceWarehouseId": godown, "items": [{"medicineId": empty, "quantity": 1}]})
    call("push short", "POST", path, json={
        **push, "sourceWarehouseId": godown, "items": [{"medicineId": para, "quantity": 9999}]})
    pushed = call("push", "POST", path, who="checker",
                  json={**push, "sourceWarehouseId": godown})["data"]["id"]
    call("push receive", "POST", f"{path}/{pushed}/receive", json={})

    back = {"kind": "return", "items": [{"medicineId": amox, "quantity": 2}]}
    call("return unnamed", "POST", path, json=back)
    call("return solo", "POST", path, json={**back, "sourcePharmacyId": solo})
    returned = call("return", "POST", path, json={**back, "sourcePharmacyId": fed})["data"]["id"]
    call("return receive", "POST", f"{path}/{returned}/receive", json={"items": []})
    state("after return")

    call("cancel requisition bad", "POST", f"/requisitions/{draft}/cancel", json={})
    call("cancel requisition blank", "POST", f"/requisitions/{draft}/cancel",
         json={"reason": " "})
    call("cancel requisition", "POST", f"/requisitions/{draft}/cancel", who="checker",
         json={"reason": "not needed"})
    call("cancel cancelled", "POST", f"/requisitions/{draft}/cancel", json={"reason": "x"})

    call("suggest bad", "POST", "/requisitions/suggest", json={"pharmacyId": 1, "x": 2})
    call("suggest solo", "POST", "/requisitions/suggest", json={"pharmacyId": solo})
    call("suggest nothing", "POST", "/requisitions/suggest", json={"pharmacyId": fed_north})
    _query(engine, 'UPDATE pharmacy_stock_balances SET "reorderLevel" = 90, "maxStockLevel" = 150'
                   ' WHERE "tenantId" = :t AND "batchId" = :b AND "pharmacyId" = :p',
           t=t, b=at_fed, p=fed)
    call("suggest", "POST", "/requisitions/suggest", json={"pharmacyId": fed})
    call("suggest again", "POST", "/requisitions/suggest", json={"pharmacyId": fed})

    call("dashboard", "GET", f"/dashboard?warehouseId={godown}")
    call("dashboard neither", "GET", "/dashboard")
    call("dashboard both", "GET", f"/dashboard?warehouseId={godown}&pharmacyId={hub}")
    call("dashboard bad", "GET", "/dashboard?warehouseId=1&branchId=2")
    call("dashboard missing", "GET", f"/dashboard?warehouseId={nothing}")
    call("dashboard clerk", "GET", f"/dashboard?warehouseId={godown}", who="clerk")
    call("dashboard clerk north", "GET", f"/dashboard?warehouseId={north_godown}", who="clerk")

    history = f"/warehouses/{godown}/batches/{early}/history"
    call("history", "GET", history)
    call("history paged", "GET", f"{history}?page=2&limit=1&order=asc")
    call("history kind", "GET", f"{history}?kind=sent&dateFrom=2020-01-01&dateTo=2035-01-01")
    call("history old", "GET", f"{history}?dateTo=2020-01-01")
    call("history bad", "GET", f"{history}?page=0&limit=500&kind=x&order=up&dateFrom=x")
    call("history amox", "GET", f"/warehouses/{godown}/batches/{amox_batch}/history")
    call("history no batch", "GET", f"/warehouses/{godown}/batches/{nothing}/history")
    call("history no godown", "GET", f"/warehouses/{nothing}/batches/{early}/history")
    call("history bad ids", "GET", "/warehouses/a/batches/b/history")
    call("history clerk", "GET", history, who="clerk")
    call("history foreign", "GET", history, who=foreign)

    staff = f"/warehouses/{godown}/staff"
    call("staff empty", "GET", staff)
    call("staff bad", "PUT", staff, json={"userIds": "x"})
    call("staff bad items", "PUT", staff, json={"userIds": ["x", "x"]})
    call("staff none", "PUT", staff, json={})
    call("staff foreign user", "PUT", staff,
         json={"userIds": [other["users"]["director"]]})
    call("staff set", "PUT", staff, json={"userIds": [clinic["users"]["checker"]]})
    call("staff list", "GET", staff)
    call("staff missing", "GET", f"/warehouses/{nothing}/staff")
    call("staff put missing", "PUT", f"/warehouses/{nothing}/staff", json={"userIds": []})
    call("staff foreign", "GET", staff, who=foreign)
    call("staff no permission", "GET", staff, who="nobody")
    call("sources staffed", "GET", "/sources", who="clerk")
    call("dashboard posted", "GET", f"/dashboard?warehouseId={godown}", who="checker")
    call("staff clear", "PUT", staff, json={"userIds": []})

    mode("hub")
    call("hub sources", "GET", "/sources")
    call("hub sources clerk", "GET", "/sources", who="clerk")
    call("hub wrong godown", "POST", "/requisitions", json={
        "pharmacyId": spoke, "sourceWarehouseId": godown, "items": [line(para, 1)]})
    hub_req = call("hub requisition", "POST", "/requisitions", json={
        "pharmacyId": spoke, "submit": True, "items": [line(para, 1)]})["data"]["id"]
    call("hub approve", "POST", f"/requisitions/{hub_req}/approve", json={})
    call("hub dispatch short", "POST", path, json={"requisitionId": hub_req})
    batch(para, "P-HUB", 300, 9, 4, pharmacy=hub)
    call("hub dispatch all", "POST", path, json={"requisitionId": hub_req})
    call("hub dashboard", "GET", f"/dashboard?pharmacyId={hub}")

    call.note("activity", _query(
        engine, 'SELECT a.action::text AS action, a."entityType", a."oldData", a."newData" FROM'
                ' activity_logs a WHERE a."tenantId" = :t ORDER BY a."createdAt", a."entityType"',
        t=t))
    call.note("notices", _query(
        engine, 'SELECT n.title, n.message, n.type::text AS type, n."actionLabel", n."actionUrl",'
                ' n."entityType", split_part(u.email, \'-\', 1) AS who FROM notifications n'
                ' JOIN users u ON u.id = n."userId" WHERE n."tenantId" = :t'
                ' AND n."deletedAt" IS NULL ORDER BY n.title, n.message, who', t=t))
    call.note("transactions", _query(
        engine, 'SELECT code, type::text AS type, quantity, "previousStock", "newStock",'
                ' "unitPrice"::text AS price, amount::text AS amount, reason, notes,'
                ' "referenceCode", "warehouseId"::text AS w, "pharmacyId"::text AS p,'
                ' "sourcePharmacyId"::text AS s, "destinationPharmacyId"::text AS d,'
                ' "batchNo" FROM pharmacy_stock_transactions WHERE "tenantId" = :t ORDER BY code',
        t=t))
    call.raw = [(step, status, _ordered(body, call.names)) for step, status, body in call.raw]
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_pharmacy_stock_supply(results):
    for step in ("sources", "create draft", "list", "get", "update", "submit", "approve",
                 "dispatch part", "note", "challan", "receive", "cancel note", "push", "return",
                 "suggest", "dashboard", "history", "staff set", "hub dashboard"):
        assert results[step][0] in (200, 201), (step, results[step])
    assert results["get foreign"][0] == 404
    assert results["create none"][0] == 403


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report

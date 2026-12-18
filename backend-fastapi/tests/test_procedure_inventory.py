"""Procedure inventory, alone and against NestJS. Setup: see test_tax_rates.py."""

import base64
import json
import os
import uuid
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from tests import scenario
from tests.grants import DeepRecorder, grant
from tests.harness import differences, director_clinic
from tests.test_tax_rates import app, pytestmark  # noqa: F401  (shared fixture and skip)

PERMISSIONS = json.loads(
    (Path(__file__).parent.parent / "app/data/permissions.json").read_text("utf-8"))["permissions"]
KEYS = [k for k in PERMISSIONS if k.startswith(tuple(
    f"tenant:procedure.{f}:" for f in ("equipment", "consumables", "suppliers",
                                       "purchase-orders")))]
PLAN = tuple({PERMISSIONS[k]["requirement"]["slug"] for k in KEYS
              if "slug" in PERMISSIONS[k]["requirement"]})
TIMES = ("lastRestocked", "transactionDate")


class Recorder(DeepRecorder):
    def _clean(self, value):
        if isinstance(value, dict):
            value = {k: "<time>" if k in TIMES and v else v for k, v in value.items()}
        return super()._clean(value)


def _clinic(engine):
    clinic = director_clinic(engine, "procedure.equipment", (), PLAN)
    grant(engine, clinic, "director", *KEYS)
    return clinic


def _stable(value):
    """Order lines have no ORDER BY in NestJS either, so compare them by name."""
    if isinstance(value, dict):
        return {k: _stable(v) for k, v in value.items()}
    if isinstance(value, list):
        items = [_stable(v) for v in value]
        if items and all(isinstance(v, dict) and "consumableName" in v for v in items):
            items.sort(key=lambda v: str(v["consumableName"]))
            # Row ids follow the insert order, which is equally undefined here.
            items = [{k: v for k, v in item.items() if k != "id"} for item in items]
        return items
    return value


def run(client, engine):
    clinic, other = _clinic(engine), _clinic(engine)
    t = clinic["tenant"]
    with engine.begin() as c:
        add = lambda sql, **p: scenario._one(c, sql, t=t, **p)
        d1 = add("INSERT INTO departments (\"tenantId\", name, type) VALUES (:t, 'Skin', 'Clinical')")
        d2 = add("INSERT INTO departments (\"tenantId\", name, type) VALUES (:t, 'Hair', 'Clinical')")
    branch, nothing = clinic["branch"], str(uuid.uuid4())
    call = Recorder(client, "/api/v1/procedures/inventory", clinic, names={
        d1: "<d1>", d2: "<d2>", branch: "<main>", other["branch"]: "<other>",
        clinic["users"]["director"]: "<user>"})

    def made(step, path, body):
        answer = call(step, "POST", path, json=body)
        assert answer["data"], (step, answer)
        return answer["data"]["id"]

    def upload(step, path, content, filename="f.csv"):
        return call(step, "POST", f"{path}/import",
                    files={"file": (filename, content, "text/csv")})

    def export(step, path, query=""):
        data = client.get(f"/api/v1/procedures/inventory/{path}/export{query}",
                          headers=scenario.headers(clinic, "director")).json()["data"]
        lines = base64.b64decode(data["base64"]).decode().split("\n")
        call.log.append((step, 200, [data["fileName"], data["contentType"], lines]))

    foreign = scenario.headers(other, "director")

    # Suppliers
    call("supplier empty list", "GET", "/suppliers")
    for label, body in {
        "empty": {}, "types": {"name": 1, "code": 2, "status": "x", "rating": -1,
                               "isActive": "y", "address": 4},
        "phone": {"name": "Cc", "phone": "ab", "email": "no"},
        "blank contact": {"name": "c", "phone": " ", "email": ""},
        "phone number": {"name": "Cc", "phone": 5}, "unknown": {"name": "ok", "x": 1},
    }.items():
        call(f"supplier validation {label}", "POST", "/suppliers", json=body)
    acme = made("supplier create", "/suppliers", {
        "name": " Acme ", "email": "a@x.in", "phone": "98765 43210", "rating": 4.567,
        "address": " Road ", "gstin": "G1", "paymentTerms": "Net 30"})
    beta = made("supplier create off", "/suppliers", {"name": "Beta", "isActive": False,
                                                      "code": " sup-b "})
    call("supplier duplicate email", "POST", "/suppliers", json={"name": "Dd", "email": "A@X.in"})
    call("supplier list", "GET", "/suppliers?sortBy=name:ASC")
    call("supplier search", "GET", "/suppliers?search=acm&filter.status=Active")
    call("supplier options", "GET", "/suppliers/options?search=%20AC")
    call("supplier options bad", "GET", "/suppliers/options?x=1")
    call("supplier get", "GET", f"/suppliers/{acme}")
    call("supplier get foreign", "GET", f"/suppliers/{acme}", who=foreign)
    call("supplier get bad", "GET", "/suppliers/abc")
    call("supplier update same", "PUT", f"/suppliers/{beta}", json={"name": "Beta"})
    call("supplier update", "PUT", f"/suppliers/{beta}",
         json={"name": "Beta Two", "status": "Active", "rating": 3})
    call("supplier update email taken", "PUT", f"/suppliers/{beta}",
         json={"name": "Beta", "email": "a@x.in"})
    call("supplier update off", "PUT", f"/suppliers/{beta}",
         json={"name": "Beta", "isActive": False})

    # Consumables
    call("consumable empty list", "GET", "/consumables")
    for label, body in {
        "empty": {}, "types": {"name": "a", "category": "x", "unit": "y", "stockQty": 1.5,
                               "minStockLevel": -1, "purchasePrice": "1", "expiryDate": "soon",
                               "supplierId": "1", "status": "z", "usageType": 2},
        "unknown": {"name": "ok", "category": "Medicine", "unit": "ml", "x": 1},
    }.items():
        call(f"consumable validation {label}", "POST", "/consumables", json=body)
    base = {"name": "Gauze", "category": "Consumable", "unit": "pcs"}
    call("consumable range", "POST", "/consumables",
         json={**base, "minStockLevel": 5, "maxStockLevel": 2})
    call("consumable foreign supplier", "POST", "/consumables",
         json={**base, "supplierId": nothing})
    gauze = made("consumable create", "/consumables", {
        **base, "stockQty": 10, "minStockLevel": 3, "purchasePrice": 2.5, "issuePrice": 4,
        "batchNo": " B1 ", "expiryDate": "2030-01-05"})
    plain = made("consumable create plain", "/consumables", {**base, "name": "Ampoule",
                                                             "usageType": "Reusable"})
    made("consumable create expiring", "/consumables",
         {**base, "name": "Old", "stockQty": 1, "expiryDate": "2020-01-01"})
    call("consumable list", "GET", "/consumables?sortBy=name:ASC")
    call("consumable list filtered", "GET",
         "/consumables?filter.status=$in:Expired,Out%20of%20Stock&search=a&limit=1&page=2")
    call("consumable summary", "GET", "/consumables/summary")
    call("consumable options", "GET", "/consumables/options?search=au&limit=5")
    call("consumable options all", "GET", "/consumables/options")
    call("consumable options bad", "GET", "/consumables/options?limit=26&x=1")
    call("consumable get", "GET", f"/consumables/{gauze}")
    call("consumable get foreign", "GET", f"/consumables/{gauze}", who=foreign)
    full = {**base, "stockQty": 10, "minStockLevel": 3, "purchasePrice": 2.5, "issuePrice": 4,
            "batchNo": "B1", "expiryDate": "2030-01-05", "status": "In Stock"}
    call("consumable update same", "PUT", f"/consumables/{gauze}", json=full)
    call("consumable update stock down", "PUT", f"/consumables/{gauze}",
         json={**full, "stockQty": 2})
    call("consumable update stock up", "PUT", f"/consumables/{gauze}",
         json={**base, "stockQty": 20, "status": "Low Stock", "supplierId": acme})
    call("consumable update supplier kept", "PUT", f"/consumables/{gauze}",
         json={**base, "supplierId": beta})
    call("consumable update bad range", "PUT", f"/consumables/{gauze}",
         json={**base, "maxStockLevel": 1})
    call("consumable update both bad", "PUT", "/consumables/abc", json={})
    for label, body in {
        "empty": {}, "types": {"type": "x", "quantity": "1", "unitPrice": -1,
                               "referenceType": "y", "reason": 1},
        "zero": {"type": "Stock In", "quantity": 0},
        "below": {"type": "Stock Out", "quantity": 999},
    }.items():
        call(f"adjust {label}", "POST", f"/consumables/{gauze}/stock-adjustments", json=body)
    call("adjust in", "POST", f"/consumables/{gauze}/stock-adjustments", json={
        "type": "Stock In", "quantity": 5, "unitPrice": 1.234, "referenceType": "Audit",
        "referenceCode": "A1", "reason": "count", "notes": "n"})
    call("adjust out", "POST", f"/consumables/{gauze}/stock-adjustments",
         json={"type": "Expired Removal", "quantity": 1})
    call("adjust foreign", "POST", f"/consumables/{gauze}/stock-adjustments",
         json={"type": "Stock In", "quantity": 5}, who=foreign)
    call("ledger", "GET", f"/consumables/{gauze}/stock-transactions?sortBy=createdAt:ASC")
    call("ledger search", "GET",
         f"/consumables/{gauze}/stock-transactions?search=gauz&filter.type=Stock%20In")

    # Equipment
    call("equipment empty list", "GET", "/equipment")
    for label, body in {
        "empty": {}, "types": {"name": "a", "category": 1, "departmentId": "x", "status": "y",
                               "purchaseDate": "no", "maintenanceNotes": 3},
    }.items():
        call(f"equipment validation {label}", "POST", "/equipment", json=body)
    scope = {"name": "Laser", "category": "Light"}
    call("equipment foreign branch", "POST", "/equipment",
         json={**scope, "branchId": other["branch"]})
    call("equipment foreign department", "POST", "/equipment",
         json={**scope, "departmentId": nothing})
    laser = made("equipment create", "/equipment", {
        **scope, "departmentId": d1, "branchId": branch, "supplierId": acme,
        "purchaseDate": "2026-01-02T10:00:00Z", "serialNumber": " S1 "})
    lamp = made("equipment create plain", "/equipment", {"name": "Lamp", "category": "Light",
                                                         "code": " lmp-1 "})
    call("equipment list", "GET", "/equipment?sortBy=department.name:ASC")
    call("equipment list search", "GET", "/equipment?search=skin&filter.status=Available")
    call("equipment options", "GET", "/equipment/options?search=la")
    call("equipment summary", "GET", "/equipment/summary")
    call("equipment get", "GET", f"/equipment/{laser}")
    call("equipment get foreign", "GET", f"/equipment/{laser}", who=foreign)
    call("equipment update kept links", "PUT", f"/equipment/{laser}",
         json={**scope, "departmentId": d2, "status": "In Use"})
    call("equipment update sets links", "PUT", f"/equipment/{lamp}", json={
        "name": "Lamp", "category": "Light", "departmentId": d2, "branchId": branch,
        "supplierId": beta, "isActive": False})
    call("equipment status bad", "PATCH", f"/equipment/{laser}/status", json={})
    call("equipment status", "PATCH", f"/equipment/{laser}/status", json={"status": "Retired"})
    logs = f"/equipment/{lamp}/maintenance-logs"
    call("log validation", "POST", logs, json={})
    call("log create", "POST", logs, json={
        "serviceDate": "2026-02-01T09:00:00Z", "vendorName": " V ", "notes": "done",
        "statusBefore": "Available", "statusAfter": "Under Maintenance"})
    call("log create older", "POST", logs, json={
        "serviceDate": "2025-02-01", "nextDueDate": "2027-01-01",
        "statusBefore": "Under Maintenance", "statusAfter": "Available"})
    call("log list", "GET", logs)
    call("log foreign", "GET", logs, who=foreign)

    # Purchase orders
    line = {"consumableId": gauze, "qty": 3, "unitPrice": 2.555, "gstPercent": 18}
    order = {"supplierId": acme, "orderDate": "2026-01-02", "items": [line]}
    call("order empty list", "GET", "/purchase-orders")
    for label, body in {
        "empty": {}, "items text": {**order, "items": "x"},
        "items bad": {**order, "items": [{"consumableId": "1", "qty": 0, "unitPrice": -1}, 2]},
        "foreign supplier": {**order, "supplierId": nothing},
        "foreign item": {**order, "items": [{**line, "consumableId": nothing}]},
    }.items():
        call(f"order validation {label}", "POST", "/purchase-orders", json=body)
    first = call("order create", "POST", "/purchase-orders", json={
        **order, "notes": " n ", "expectedDelivery": "2026-02-01",
        "items": [line, {"consumableId": plain, "qty": 2, "unitPrice": 10}]})["data"]
    second = made("order create empty", "/purchase-orders", {**order, "items": []})
    call("order list", "GET", "/purchase-orders?sortBy=code:ASC&search=acm")
    call("order get", "GET", f"/purchase-orders/{first['id']}")
    call("order get foreign", "GET", f"/purchase-orders/{first['id']}", who=foreign)
    call("order update", "PUT", f"/purchase-orders/{first['id']}", json={
        "supplierId": beta, "orderDate": "2026-01-03",
        "items": [{**line, "qty": 4}, {"consumableId": plain, "qty": 2, "unitPrice": 10}]})
    call("order status bad", "PATCH", f"/purchase-orders/{second}/status", json={"status": "x"})
    call("order status", "PATCH", f"/purchase-orders/{second}/status",
         json={"status": "Cancelled"})
    call("order update cancelled", "PUT", f"/purchase-orders/{second}", json=order)
    call("receive cancelled", "POST", f"/purchase-orders/{second}/receive", json={"items": []})
    lines = client.get(f"/api/v1/procedures/inventory/purchase-orders/{first['id']}",
                       headers=scenario.headers(clinic, "director")).json()["data"]["items"]
    by_name = {i["consumableName"]: i["id"] for i in lines}
    receive = f"/purchase-orders/{first['id']}/receive"
    call("receive validation", "POST", receive, json={"items": [{"receivedQty": -1}]})
    call("receive missing", "POST", receive,
         json={"items": [{"itemId": nothing, "receivedQty": 1}]})
    call("receive too much", "POST", receive,
         json={"items": [{"itemId": by_name["Gauze"], "receivedQty": 99}]})
    call("receive part", "POST", receive, json={
        "receivedDate": "2026-03-01T00:00:00Z",
        "items": [{"itemId": by_name["Gauze"], "receivedQty": 2}]})
    call("receive rest", "POST", receive, json={
        "items": [{"itemId": by_name["Gauze"], "receivedQty": 2},
                  {"itemId": by_name["Ampoule"], "receivedQty": 2}]})
    call("supplier after orders", "GET", f"/suppliers/{acme}")

    # Exports, templates, imports
    export("export equipment", "equipment", "?sortBy=name:ASC")
    export("export equipment search", "equipment", "?search=lamp")
    export("export consumables", "consumables", "?search=gauze&filter.status=Expired")
    export("export suppliers one column", "suppliers", "?search=zzz&searchBy=name")
    export("export suppliers", "suppliers", "?search=acme&searchBy=name&searchBy=code")
    for path in ("equipment", "consumables", "suppliers"):
        call(f"template {path}", "GET", f"/{path}/import-template")
    upload("import suppliers", "/suppliers",
           "name,code,rating,phone,status,isActive\nGamma,,4,,,\nacme,,,,,no\nA,,,,,\n"
           "Delta,,x,,,\nBeta,sup-b,,123,,\n")
    upload("import consumables", "/consumables",
           "name,category,unit,stockQty,purchasePrice,expiryDate\n"
           "gauze,Consumable,pcs,,3,\nTape,Disposable,rolls,4.9,1.5,2031-05-06\n"
           "Bad,Nope,pcs,,,\n,Medicine,ml,,,\n")
    upload("import equipment", "/equipment",
           "name,category,code,status,isActive,purchaseDate\nlamp,Light,,Available,yes,\n"
           "Probe,Tool,,Broken,,\nDrill,Tool,,,,2026-04-05\n")
    upload("import headers", "/equipment", "name\nx\n")
    call("import not multipart", "POST", "/consumables/import", json={})
    call("after import consumables", "GET", "/consumables?sortBy=name:ASC")
    call("after import equipment", "GET", "/equipment?sortBy=name:ASC")
    call("after import suppliers", "GET", "/suppliers?sortBy=name:ASC")

    # Deletes and permission
    for path, entry in (("equipment", lamp), ("consumables", plain), ("suppliers", beta)):
        call(f"delete foreign {path}", "DELETE", f"/{path}/{entry}", who=foreign)
        call(f"delete {path}", "DELETE", f"/{path}/{entry}")
        call(f"delete again {path}", "DELETE", f"/{path}/{entry}")
    for path in ("equipment", "consumables", "suppliers", "purchase-orders"):
        call(f"needs permission {path}", "GET", f"/{path}", who="nobody")
    with engine.connect() as c:
        journal = c.execute(text(
            'SELECT action::text, "entityType", "oldData", "newData" FROM activity_logs'
            ' WHERE "tenantId" = :t ORDER BY "createdAt", "entityType"'), {"t": t}).all()
    call.log.append(("journal", 0, call._clean([list(row) for row in journal])))
    return [(step, status, _stable(body)) for step, status, body in call.log]


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    log = run(TestClient(app, raise_server_exceptions=False), app.state.engine)
    return {step: (status, body) for step, status, body in log}


def test_procedure_inventory(results):
    for step in ("supplier list", "consumable list", "equipment list", "order list", "ledger",
                 "log list", "order update", "delete equipment", "consumable summary"):
        assert results[step][0] == 200, (step, results[step])
    for step in ("supplier create", "consumable create", "equipment create", "order create",
                 "adjust in", "log create", "receive part", "receive rest", "import equipment"):
        assert results[step][0] == 201, (step, results[step])
    assert results["consumable get foreign"][0] == 404
    assert results["needs permission equipment"][0] == 403


@pytest.mark.skipif(not os.environ.get("NEST_URL"), reason="NEST_URL not set")
def test_same_responses_as_nestjs(app, results):  # noqa: F811
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=30) as client:
        theirs = run(client, app.state.engine)
    report = differences(theirs, results)
    assert not report, report

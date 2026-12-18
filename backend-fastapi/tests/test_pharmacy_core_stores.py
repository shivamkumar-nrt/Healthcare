"""Department stores, indents and consumptions, against FastAPI and the live NestJS."""

import pytest

from tests import pharmacy_core as core
from tests.tenant_grants import grant


def stocked(engine, clinic, name, code, batches=(("B1", "2028-03-31", 40), ("B2", "2029-01-31", 30))):
    """One medicine with its batches on the shelf."""
    tenant = clinic["tenant"]
    medicine = core.add(engine, "pharmacy_medicines", tenantId=tenant, code=code, name=name,
                        genericName="g", category="c", manufacturer="m", mrp=12,
                        purchasePrice=5, sellingPrice=10, salesUnitLabel="Tablet",
                        stockQty=sum(b[2] for b in batches))
    ids = [core.add(engine, "pharmacy_medicine_batches", tenantId=tenant, medicineId=medicine,
                    batchNo=no, expiryDate=expiry, stockQty=qty, mrp=12, purchasePrice=price,
                    sellingPrice=10)
           for price, (no, expiry, qty) in enumerate(batches, start=4)]
    return medicine, ids


def ledger(call, engine):
    call.rows(engine, "ledger",
              'SELECT type, "referenceType", quantity, "previousStock", "newStock", "unitPrice",'
              ' reason, notes, "batchNo", "departmentStoreId" IS NULL, "fefoOverrideReason"'
              ' FROM pharmacy_stock_transactions WHERE "tenantId" = :t ORDER BY "createdAt", code')
    call.rows(engine, "batches",
              'SELECT "batchNo", "stockQty" FROM pharmacy_medicine_batches WHERE "tenantId" = :t'
              ' ORDER BY "batchNo", "stockQty"')
    call.rows(engine, "balances",
              'SELECT "locationType", "stockQty" FROM pharmacy_stock_balances'
              ' WHERE "tenantId" = :t ORDER BY "createdAt", "stockQty"')
    call.rows(engine, "notices",
              'SELECT title, message, type, "entityType", "actionUrl" FROM notifications'
              ' WHERE "tenantId" = :t ORDER BY "createdAt", title')


def widen_enum(engine):
    """No NestJS migration adds these reference types, so on a migrated database issue, return
    and procedure consumption end in a 500 on both servers. Widened to exercise the rest."""
    with engine.connect().execution_options(isolation_level="AUTOCOMMIT") as c:
        for value in ("Indent", "Procedure", "Department Return"):
            c.exec_driver_sql("ALTER TYPE pharmacy_stock_reference_type_enum"
                              f" ADD VALUE IF NOT EXISTS '{value}'")


def run(client, engine):
    widen_enum(engine)
    clinic, other = core.clinic(engine), core.clinic(engine)
    grant(engine, clinic, {"pharmacy.dispensing": ("issue",)}, "reader")
    call = core.Calls(client, clinic)
    core.sql(engine, "UPDATE branches SET code = 'MAIN' WHERE id = :i", i=clinic["branch"])
    medicine, (first, second) = stocked(engine, clinic, "Arnica", "M1")
    spare, _ = stocked(engine, clinic, "Belladonna", "M2", (("Z1", "2028-06-30", 5),))

    call("stores empty", "GET", "/department-stores")
    call("store bad", "POST", "/department-stores",
         json={"name": 1, "code": "c" * 41, "wardId": "x", "zz": 1})
    call("store no branch", "POST", "/department-stores",
         json={"name": "A", "code": "A", "branchId": core.new_id()})
    store = call("store create", "POST", "/department-stores", json={
        "name": " Room One ", "code": " r1 ", "branchId": clinic["branch"],
        "description": " d ", "custodianUserId": clinic["users"]["director"]})["id"]
    call.names[store] = "<store>"
    second_store = call("store two", "POST", "/department-stores", json={
        "name": "Another", "code": "A2", "branchId": clinic["branch"]})["id"]
    call("store duplicate", "POST", "/department-stores",
         json={"name": "B", "code": "R1", "branchId": clinic["branch"]})
    call("store bad ward", "POST", "/department-stores",
         json={"name": "B", "code": "W", "branchId": clinic["branch"], "wardId": core.new_id()})
    call("store update bad both", "PUT", "/department-stores/x", json={"isActive": "y"})
    call("store update bad id", "PUT", "/department-stores/x", json={})
    call("store update missing", "PUT", f"/department-stores/{core.new_id()}", json={})
    call("store update foreign", "PUT", f"/department-stores/{store}", clinic=other, json={})
    call("store update same", "PUT", f"/department-stores/{store}", json={})
    call("store update", "PUT", f"/department-stores/{store}",
         json={"name": "Room 1", "description": "", "custodianUserId": None})
    call("store null name", "PUT", f"/department-stores/{store}", json={"name": None})
    call("store off", "PUT", f"/department-stores/{second_store}", json={"isActive": False})
    call("stores", "GET", "/department-stores")
    call("stores all", "GET", "/department-stores?includeInactive=true")
    call("stores reader", "GET", "/department-stores", who="reader")
    call("store create reader forbidden", "POST", "/department-stores", who="editor", json={})

    base = {"departmentStoreId": store}
    call("indent bad", "POST", "/indents", json={
        "departmentStoreId": "x", "requiredBy": "soon", "items": [], "submit": "y", "zz": 1})
    call("indent bad lines", "POST", "/indents",
         json={**base, "items": [{"medicineId": "x", "qty": 0, "zz": 1}, "no"]})
    call("indent no store", "POST", "/indents",
         json={"departmentStoreId": core.new_id(), "items": [{"medicineId": medicine, "qty": 1}]})
    call("indent closed store", "POST", "/indents",
         json={"departmentStoreId": second_store, "items": [{"medicineId": medicine, "qty": 1}]})
    call("indent bad medicine", "POST", "/indents",
         json={**base, "items": [{"medicineId": core.new_id(), "qty": 1}]})
    made = call("indent create", "POST", "/indents", json={
        **base, "purpose": " p ", "requiredBy": "2027-02-01", "notes": "n",
        "items": [{"medicineId": medicine, "qty": "20", "notes": " x "}]})
    indent, item = made["id"], made["items"][0]["id"]
    draft = call("indent draft", "POST", "/indents",
                 json={**base, "submit": False, "items": [{"medicineId": spare, "qty": 9}]})
    call("indent update bad both", "PUT", "/indents/x", json={"items": [{}]})
    call("indent update bad id", "PUT", "/indents/x", json={})
    call("indent update missing", "PUT", f"/indents/{core.new_id()}", json={})
    call("issue draft", "POST", f"/indents/{draft['id']}/issue",
         json={"items": [{"indentItemId": draft["items"][0]["id"], "qty": 1}]})
    call("indent update empty items", "PUT", f"/indents/{draft['id']}", json={"items": []})
    call("indent update items", "PUT", f"/indents/{draft['id']}",
         json={"items": [{"medicineId": spare, "qty": 2}]})
    call("indent update", "PUT", f"/indents/{draft['id']}",
         json={"purpose": " q ", "requiredBy": "2027-03-04", "submit": True, "notes": ""})
    call("indent list", "GET", "/indents")
    call("indent list filtered", "GET",
         f"/indents?departmentStoreId={store}&status=Submitted&limit=1&branchId={clinic['branch']}")
    call("indent list bad", "GET", "/indents?status=x&limit=0&departmentStoreId=1&zz=1")
    call("indent get", "GET", f"/indents/{indent}")
    call("indent get reader", "GET", f"/indents/{indent}", who="reader")
    call("indent get foreign", "GET", f"/indents/{indent}", clinic=other)
    call("indent get bad", "GET", "/indents/x")

    issue = f"/indents/{indent}/issue"
    call("issue bad both", "POST", "/indents/x/issue", json={"items": []})
    call("issue bad id", "POST", "/indents/x/issue",
         json={"items": [{"indentItemId": item, "qty": 1}]})
    call("issue bad line", "POST", issue,
         json={"items": [{"indentItemId": "x", "qty": 1.5, "batchId": 1,
                          "fefoOverrideReason": "because"}]})
    call("issue other line", "POST", issue,
         json={"items": [{"indentItemId": core.new_id(), "qty": 1}]})
    call("issue too much", "POST", issue, json={"items": [{"indentItemId": item, "qty": 21}]})
    call("issue skips", "POST", issue,
         json={"items": [{"indentItemId": item, "qty": 1, "batchId": second}]})
    call("issue foreign batch", "POST", issue,
         json={"items": [{"indentItemId": item, "qty": 1, "batchId": core.new_id()}]})
    call("issue override", "POST", issue, json={"notes": " first ", "items": [
        {"indentItemId": item, "qty": 3, "batchId": second,
         "fefoOverrideReason": "Damaged pack", "fefoOverrideNote": " torn "}]})
    call("issue fefo", "POST", issue, json={"items": [{"indentItemId": item, "qty": 12}]})
    call("cancel issued", "POST", f"/indents/{indent}/cancel", json={})
    call("update issued", "PUT", f"/indents/{indent}", json={})
    call("store stock", "GET", f"/department-stores/{store}/stock")
    call("store stock foreign", "GET", f"/department-stores/{store}/stock", clinic=other)
    call("store stock bad", "GET", "/department-stores/x/stock")
    call("store off held", "PUT", f"/department-stores/{store}", json={"isActive": False})

    back = f"/indents/{indent}/return"
    call("return bad", "POST", "/indents/x/return", json={"items": [{}], "reason": "r" * 501})
    call("return too much", "POST", back,
         json={"items": [{"indentItemId": item, "qty": 99, "batchId": first}]})
    call("return", "POST", back, json={"reason": " unused ", "items": [
        {"indentItemId": item, "qty": 2, "batchId": first}]})

    call("consume bad", "POST", "/consumptions",
         json={"reason": "x", "items": [{"qty": "a"}]})
    call("consume names record", "POST", "/consumptions", json={
        **base, "reason": "Wastage", "procedureRecordId": core.new_id(),
        "items": [{"medicineId": medicine, "qty": 1}]})
    call("consume needs record", "POST", "/consumptions", json={
        **base, "reason": "Procedure", "items": [{"medicineId": medicine, "qty": 1}]})
    call("consume too much", "POST", "/consumptions", json={
        **base, "reason": "Wastage", "items": [{"medicineId": medicine, "qty": 99}]})
    call("consume nothing held", "POST", "/consumptions", json={
        **base, "reason": "Wastage", "items": [{"medicineId": spare, "qty": 1}]})
    call("consume", "POST", "/consumptions", json={
        **base, "reason": "Breakage", "notes": " dropped ",
        "items": [{"medicineId": medicine, "qty": 4, "indentItemId": item}]})
    call("consumptions", "GET", "/consumptions")
    call("consumptions reader", "GET",
         f"/consumptions?departmentStoreId={store}&reason=Breakage&limit=1", who="reader")
    call("consumptions bad", "GET", "/consumptions?reason=x&procedureRecordId=1&limit=a")
    call("procedure cost", "GET", f"/consumptions/procedure/{core.new_id()}")
    call("procedure cost bad", "GET", "/consumptions/procedure/x")

    call("cancel draft", "POST", f"/indents/{draft['id']}/cancel", json={"reason": " no need "})
    call("cancel again", "POST", f"/indents/{draft['id']}/cancel", json={})
    call("issue cancelled", "POST", f"/indents/{draft['id']}/issue",
         json={"items": [{"indentItemId": draft["items"][0]["id"], "qty": 1}]})
    call("cancel bad", "POST", "/indents/x/cancel", json={"reason": 1})
    call("indent list end", "GET", "/indents")
    ledger(call, engine)
    call.journal(engine)
    return call.log


@pytest.fixture(scope="module")
def app():
    return core.app_fixture()


@pytest.fixture(scope="module")
def ours(app):
    return core.results_of(run, app)


def test_works(ours):
    for step in ("store create", "stores", "indent create", "indent list", "indent get",
                 "issue fefo", "store stock", "return", "consume", "consumptions",
                 "procedure cost", "cancel draft"):
        assert ours[step][0] in (200, 201), (step, ours[step])


def test_matches_nestjs(app, ours):
    core.compare(run, app, ours)

"""Godown and pharmacy counter records, against NestJS."""

import pytest

from tests.pharmacy_core import app_fixture, compare, results_of
from tests.pharmacy_support import Recorder, _user, clinic, insert, medicine
from tests.test_pharmacy_core2_b import other_headers

BASE = "/api/v1/pharmacy"
MISSING = "00000000-0000-4000-8000-000000000000"


@pytest.fixture(scope="module")
def app():
    return app_fixture()


def run(client, engine):
    c, other = clinic(engine), clinic(engine)
    t = c["tenant"]
    m = medicine(engine, t, "Aspirin", "A1", stockQty=30)
    batch = insert(engine, "pharmacy_medicine_batches", tenantId=t, medicineId=m, batchNo="B1",
                   expiryDate="2030-01-01", stockQty=30, purchasePrice=5, sellingPrice=9)
    call = Recorder(client, BASE, c, {m: "<m>", batch: "<b>"})
    stranger = other_headers(other)
    _user(engine, c, "Stock only", "reader", ("tenant:pharmacy.inventory:stock",))
    for step, method, path in (("wh list", "GET", "/warehouses"),
                               ("wh options", "GET", "/warehouses/options"),
                               ("wh create", "POST", "/warehouses"),
                               ("wh delete", "DELETE", f"/warehouses/{MISSING}"),
                               ("ph list", "GET", "/pharmacies"),
                               ("ph options", "GET", "/pharmacies/options"),
                               ("ph create", "POST", "/pharmacies")):
        call(f"reader {step}", method, path, who="reader")

    call("wh empty", "GET", "/warehouses")
    call("wh bad", "POST", "/warehouses", json={})
    call("wh bad types", "POST", "/warehouses", json={
        "name": 1, "code": "x" * 41, "branchId": "n", "isActive": "yes", "zz": 1,
        "description": 2, "phone": 5})
    call("wh branch gone", "POST", "/warehouses", json={"name": "A", "branchId": MISSING})
    first = call("wh first", "POST", "/warehouses", json={
        "name": " Central ", "email": " A@B.Com ", "description": "  "})["data"]["id"]
    second = call("wh second", "POST", "/warehouses", json={
        "name": "Side", "code": " s-1 ", "branchId": c["north"], "isDefault": True,
        "managerName": "M", "managerEmail": "Z@Z.IN", "managerPhone": " 1 "})["data"]["id"]
    call("wh dup name", "POST", "/warehouses", json={"name": "CENTRAL"})
    call("wh dup code", "POST", "/warehouses", json={"name": "New", "code": "S-1"})
    third = call("wh third", "POST", "/warehouses", json={
        "name": "Spare", "isActive": False, "branchId": None})["data"]["id"]
    call("wh list", "GET", "/warehouses")
    call("wh list false", "GET", "/warehouses?includeInactive=false")
    call("wh list extra", "GET", "/warehouses?x=1")
    call("wh options", "GET", "/warehouses/options")
    call("wh get", "GET", f"/warehouses/{second}")
    call("wh get bad", "GET", "/warehouses/abc")
    call("wh get none", "GET", f"/warehouses/{MISSING}")
    call("wh get foreign", "GET", f"/warehouses/{second}", who=stranger)
    call("wh put bad both", "PUT", "/warehouses/abc", json={})
    call("wh put bad id", "PUT", "/warehouses/abc", json={"name": "Q"})
    call("wh put none", "PUT", f"/warehouses/{MISSING}", json={"name": "Q"})
    call("wh put foreign", "PUT", f"/warehouses/{second}", who=stranger, json={"name": "Q"})
    call("wh put", "PUT", f"/warehouses/{second}", json={"name": "Side 2", "phone": "9"})
    call("wh put default", "PUT", f"/warehouses/{first}", json={
        "name": "Central", "isDefault": True, "branchId": c["branch"]})
    call("wh put dup", "PUT", f"/warehouses/{second}", json={"name": "central"})
    call("wh del default", "DELETE", f"/warehouses/{first}")
    call("wh del bad", "DELETE", "/warehouses/abc")
    call("wh del foreign", "DELETE", f"/warehouses/{third}", who=stranger)
    call("wh del", "DELETE", f"/warehouses/{third}")

    call("ph off", "GET", "/pharmacies")
    call("ph off options", "GET", "/pharmacies/options")
    call("ph off create", "POST", "/pharmacies", json={"name": "Main", "branchId": c["branch"]})
    with engine.begin() as conn:
        from sqlalchemy import text
        conn.execute(text('UPDATE pharmacy_pos_settings SET "enableMultiplePharmacies" = true'
                          ' WHERE "tenantId" = :t'), {"t": t})
    call("ph empty", "GET", "/pharmacies")
    call("ph bad", "POST", "/pharmacies", json={})
    call("ph bad types", "POST", "/pharmacies", json={
        "name": " . ", "branchId": "x", "stockMode": "no", "phone": "12", "email": "bad",
        "managerEmail": 3, "managerPhone": 4, "isDefault": "y", "warehouseId": 1})
    call("ph branch gone", "POST", "/pharmacies", json={"name": "Main", "branchId": MISSING})
    main = call("ph create", "POST", "/pharmacies", json={
        "name": " Main OPD ", "branchId": c["branch"], "stockMode": "hub",
        "phone": "9876543210", "email": "P@x.com", "allowDirectPurchase": True,
        "warehouseId": second})["data"]["id"]
    north = call("ph north", "POST", "/pharmacies", json={
        "name": "North", "code": "n1", "branchId": c["north"]})["data"]["id"]
    call("ph dup", "POST", "/pharmacies", json={"name": "north", "branchId": c["north"]})
    call("ph dup code", "POST", "/pharmacies", json={
        "name": "Xy", "code": "N1", "branchId": c["north"]})
    call("ph list", "GET", "/pharmacies")
    call("ph list clerk", "GET", "/pharmacies", who="clerk")
    call("ph options", "GET", "/pharmacies/options")
    call("ph options clerk", "GET", "/pharmacies/options", who="clerk")
    call("ph get", "GET", f"/pharmacies/{main}")
    call("ph get clerk other", "GET", f"/pharmacies/{main}", who="clerk")
    call("ph get foreign", "GET", f"/pharmacies/{main}", who=stranger)
    call("ph get bad", "GET", "/pharmacies/abc")
    call("ph put bad both", "PUT", "/pharmacies/abc", json={})
    call("ph put none", "PUT", f"/pharmacies/{MISSING}",
         json={"name": "Zed", "branchId": c["branch"]})
    call("ph put clerk other", "PUT", f"/pharmacies/{main}", who="clerk",
         json={"name": "Zed", "branchId": c["branch"]})
    call("ph put clerk move", "PUT", f"/pharmacies/{north}", who="clerk",
         json={"name": "North", "branchId": c["branch"]})
    call("ph put clerk", "PUT", f"/pharmacies/{north}", who="clerk",
         json={"name": "North B", "branchId": c["north"], "contactPerson": " k "})
    posted = insert(engine, "pharmacy_locations", tenantId=t, code="N2", name="North 2",
                    branchId=c["north"], stockMode="independent")
    call.names[posted] = "<north2>"
    insert(engine, "pharmacy_user_locations", tenantId=t, userId=c["users"]["clerk"],
           pharmacyId=posted)
    call("ph list posted", "GET", "/pharmacies", who="clerk")
    call("ph options posted", "GET", "/pharmacies/options", who="clerk")
    call("ph put posted other", "PUT", f"/pharmacies/{north}", who="clerk",
         json={"name": "North", "branchId": c["north"]})
    call("ph del posted other", "DELETE", f"/pharmacies/{north}", who="clerk")
    call("ph put", "PUT", f"/pharmacies/{north}", json={
        "name": "North", "branchId": c["north"], "isDefault": True, "isActive": True})
    call("ph del default", "DELETE", f"/pharmacies/{north}")
    call("ph del foreign", "DELETE", f"/pharmacies/{main}", who=stranger)
    call("ph del bad", "DELETE", "/pharmacies/abc")
    call("ph del", "DELETE", f"/pharmacies/{main}")
    call("ph list after", "GET", "/pharmacies")
    call("ph list all", "GET", "/pharmacies?includeInactive=true")

    with engine.begin() as conn:
        conn.execute(text('UPDATE pharmacy_pos_settings SET "warehouseManagementEnabled" = true,'
                          ' "warehouseMode" = \'godown\' WHERE "tenantId" = :t'), {"t": t})
    call("godown none", "POST", "/pharmacies", json={"name": "Fed", "branchId": c["branch"]})
    call("godown inactive", "POST", "/pharmacies", json={
        "name": "Fed", "branchId": c["branch"], "warehouseId": third})
    fed = call("godown fed", "POST", "/pharmacies", json={
        "name": "Fed", "branchId": c["branch"], "warehouseId": first,
        "allowDirectPurchase": True})["data"]["id"]
    call("godown in use", "DELETE", f"/warehouses/{second}")
    call("godown in use first", "PUT", f"/warehouses/{second}",
         json={"name": "Side", "isDefault": True})
    call("godown linked", "DELETE", f"/warehouses/{first}")
    with engine.begin() as conn:
        conn.execute(text('UPDATE pharmacy_pos_settings SET "warehouseMode" = \'hub\''
                          ' WHERE "tenantId" = :t'), {"t": t})
    call("hub unset", "POST", "/pharmacies", json={"name": "Hubbed", "branchId": c["branch"]})
    with engine.begin() as conn:
        conn.execute(text('UPDATE pharmacy_pos_settings SET "hubPharmacyId" = :p'
                          ' WHERE "tenantId" = :t'), {"t": t, "p": north})
    call("hub not hub", "POST", "/pharmacies", json={"name": "Hubbed", "branchId": c["branch"]})
    call("hub promote", "PUT", f"/pharmacies/{north}",
         json={"name": "North", "branchId": c["north"]})
    hubbed = call("hub child", "POST", "/pharmacies",
                  json={"name": "Hubbed", "branchId": c["branch"]})["data"]["id"]
    with engine.begin() as conn:
        conn.execute(text('UPDATE pharmacy_pos_settings SET "hubPharmacyId" = NULL,'
                          ' "warehouseManagementEnabled" = false WHERE "tenantId" = :t'), {"t": t})
    call("hub demote", "PUT", f"/pharmacies/{north}",
         json={"name": "North", "branchId": c["north"]})
    call("child detach", "PUT", f"/pharmacies/{hubbed}",
         json={"name": "Hubbed", "branchId": c["branch"]})
    call("fed detach", "PUT", f"/pharmacies/{fed}",
         json={"name": "Fed", "branchId": c["branch"]})

    with engine.connect() as conn:
        call.note("balances", [list(map(str, r)) for r in conn.execute(text(
            'SELECT "locationType"::text, "stockQty", COUNT(*) FROM pharmacy_stock_balances'
            ' WHERE "tenantId" = :t GROUP BY 1, 2 ORDER BY 1, 2'), {"t": t}).all()])
        call.note("counters", [list(map(str, r)) for r in conn.execute(text(
            'SELECT scope, "lastNumber" FROM pharmacy_code_counters WHERE "tenantId" = :t'
            ' ORDER BY 1'), {"t": t}).all()])
    return call.log


def test_locations(app):
    ours = results_of(run, app)
    for step in ("wh list", "wh options", "wh get", "ph list", "ph options", "ph get"):
        assert ours[step][0] == 200, (step, ours[step])
    compare(run, app, ours)

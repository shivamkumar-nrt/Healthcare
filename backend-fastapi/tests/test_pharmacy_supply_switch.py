"""PATCH pos/settings when the warehouse supply mode or the hub changes (applyStockSupplyMode and
moveGodownStockToHub), against FastAPI and the live NestJS."""

import json
import os

import httpx
import pytest
from fastapi.testclient import TestClient

from app.config import Settings
from app.main import create_app
from tests import scenario
from tests.harness import differences
from tests.pos_parity import JOURNAL, execute, finish, query, support
from tests.test_pharmacy_pos_returns import steps

BASE = "/api/v1/pharmacy"
PATCH = "/pos/settings"
SETTINGS = ('SELECT "enableMultiplePharmacies", "warehouseManagementEnabled", "warehouseMode",'
            ' "hubPharmacyId", "defaultWarehouseId", "defaultPharmacyId",'
            ' "defaultWarehouseBranchId" FROM pharmacy_pos_settings WHERE "tenantId" = :t')
LOCATIONS = ('SELECT name, code, "stockMode", "warehouseId", "parentPharmacyId",'
             ' "allowDirectPurchase", "isDefault", "isActive", "deletedAt" IS NULL'
             ' FROM pharmacy_locations WHERE "tenantId" = :t ORDER BY code')
WAREHOUSES = ('SELECT name, code, "isDefault", "isActive", "branchId" IS NULL FROM'
              ' pharmacy_warehouses WHERE "tenantId" = :t ORDER BY code')
BALANCES = ('SELECT m.name, b2."batchNo", b."locationType", b."warehouseId", b."pharmacyId",'
            ' b."stockQty" FROM pharmacy_stock_balances b JOIN pharmacy_medicines m ON'
            ' m.id = b."medicineId" JOIN pharmacy_medicine_batches b2 ON b2.id = b."batchId"'
            ' WHERE b."tenantId" = :t ORDER BY m.name, b2."batchNo", b."locationType",'
            ' b."stockQty"')
TRANSFERS = ('SELECT t.code, m.name, t."sourceWarehouseId", t."sourcePharmacyId",'
             ' t."destinationPharmacyId", t.quantity, t."receivedQty", t.status, t.reason,'
             ' t.notes, t."dispatchedAt" IS NULL, t."receivedAt" IS NULL, t."createdBy",'
             ' t."receivedBy" FROM pharmacy_stock_transfers t JOIN pharmacy_medicines m ON'
             ' m.id = t."medicineId" WHERE t."tenantId" = :t ORDER BY t.code')
LEDGER = ('SELECT t.code, m.name, t."batchNo", t.type::text, t.quantity, t."previousStock",'
          ' t."newStock", t."unitPrice", t.amount, t."referenceType"::text, t."referenceCode",'
          ' t.reason, t."warehouseId", t."pharmacyId", t."destinationPharmacyId", t."createdBy"'
          ' FROM pharmacy_stock_transactions t JOIN pharmacy_medicines m ON m.id ='
          ' t."medicineId" WHERE t."tenantId" = :t ORDER BY t.code')
MEDICINES = ('SELECT name, "stockQty", status, "batchNo" FROM pharmacy_medicines'
             ' WHERE "tenantId" = :t ORDER BY name')
COUNTERS = ('SELECT scope, "lastNumber" FROM pharmacy_code_counters WHERE "tenantId" = :t'
            ' ORDER BY scope')


def _stock(engine, tenant, found):
    """Two medicines held at a godown, one of them also at the first pharmacy."""
    warehouse = support.insert(engine, "pharmacy_warehouses", tenantId=tenant, name="Godown A",
                               code="W-A", isActive=True, isDefault=True)
    medicines = {}
    for key, name, code, batch, godown, shop in (("para", "Para", "M-1", "B1", 30, 5),
                                                 ("syrup", "Syrup", "M-2", "S1", 7, 0)):
        medicine = support.medicine(engine, tenant, name, code, stockQty=godown + shop,
                                    purchasePrice=10 if key == "para" else 4.5)
        batch_id = support.insert(
            engine, "pharmacy_medicine_batches", tenantId=tenant, medicineId=medicine,
            batchNo=batch, expiryDate="2030-01-01", stockQty=godown + shop, mrp=22,
            sellingPrice=19.5, purchasePrice=10)
        support.insert(engine, "pharmacy_stock_balances", tenantId=tenant, medicineId=medicine,
                       batchId=batch_id, locationType="warehouse", warehouseId=warehouse,
                       stockQty=godown)
        if shop:
            support.insert(engine, "pharmacy_stock_balances", tenantId=tenant,
                           medicineId=medicine, batchId=batch_id, locationType="pharmacy",
                           pharmacyId=found["p1"], stockQty=shop)
        medicines[key] = (medicine, batch_id)
    return warehouse


def _places(engine, clinic) -> dict:
    tenant = clinic["tenant"]
    found = {}
    for key, name, code, extra in (("p1", "Pharmacy One", "PH-1", {"isDefault": True}),
                                   ("p2", "Pharmacy Two", "PH-2", {}),
                                   ("off", "Closed Pharmacy", "PH-3", {"isActive": False}),
                                   ("gone", "Gone Pharmacy", "PH-4",
                                    {"deletedAt": "2026-01-01 00:00:00"})):
        found[key] = support.insert(engine, "pharmacy_locations", tenantId=tenant, name=name,
                                    code=code, branchId=clinic["branch"], stockMode="independent",
                                    **extra)
    return found


def _after(call, engine, label):
    for name, statement in (("settings", SETTINGS), ("locations", LOCATIONS),
                            ("warehouses", WAREHOUSES)):
        query(engine, call, f"{label} {name}", statement)


def run(client, engine):
    clinic, other = support.clinic(engine), support.clinic(engine)
    tenant = clinic["tenant"]
    call = support.Recorder(client, BASE, clinic)
    side = support.Recorder(client, BASE, other)
    places = _places(engine, clinic)
    godown = _stock(engine, tenant, places)
    support._user(engine, clinic, "Nobody", "nobody", ())
    call("create settings", "GET", PATCH)

    # -- switching on, refusals ----------------------------------------------------------------
    call("no mode", "PATCH", PATCH, json={"warehouseManagementEnabled": True})
    call("bad mode", "PATCH", PATCH, json={"warehouseMode": "depot"})
    call("nobody", "PATCH", PATCH, who="nobody", json={"warehouseManagementEnabled": True,
                                                       "warehouseMode": "godown"})
    call("anonymous", "PATCH", PATCH, who={}, json={"warehouseMode": "godown"})
    call("multiple on", "PATCH", PATCH, json={"enableMultiplePharmacies": True,
                                              "defaultPharmacyId": places["p1"]})
    call("hub without hub", "PATCH", PATCH, json={"warehouseManagementEnabled": True,
                                                  "warehouseMode": "hub"})
    call("hub closed", "PATCH", PATCH, json={"warehouseMode": "hub", "warehouseManagementEnabled":
                                             True, "hubPharmacyId": places["off"]})
    call("hub deleted", "PATCH", PATCH, json={"warehouseMode": "hub", "warehouseManagementEnabled":
                                              True, "hubPharmacyId": places["gone"]})
    _after(call, engine, "refused")

    # -- godown ----------------------------------------------------------------------------------
    call("godown", "PATCH", PATCH, json={"warehouseManagementEnabled": True,
                                         "warehouseMode": "godown",
                                         "defaultWarehouseId": godown})
    _after(call, engine, "godown")
    call("godown again", "PATCH", PATCH, json={"warehouseMode": "godown", "taxLabel": "GST"})

    # -- leaving godown mode with stock in it ------------------------------------------------------
    call("godown to off", "PATCH", PATCH, json={"warehouseManagementEnabled": False})
    call("godown to multiple off", "PATCH", PATCH, json={"enableMultiplePharmacies": False})
    call("godown to hub", "PATCH", PATCH, json={"warehouseMode": "hub",
                                                "hubPharmacyId": places["p1"]})
    call("move without hub", "PATCH", PATCH, json={"warehouseMode": "hub",
                                                   "moveGodownStockToHub": True})
    call("move to a closed hub", "PATCH", PATCH, json={
        "warehouseMode": "hub", "hubPharmacyId": places["off"], "moveGodownStockToHub": True})
    call("move to a deleted hub", "PATCH", PATCH, json={
        "warehouseMode": "hub", "hubPharmacyId": places["gone"], "moveGodownStockToHub": True})
    call("move flag in godown", "PATCH", PATCH, json={"moveGodownStockToHub": True})
    for name, statement in (("balances", BALANCES), ("transfers", TRANSFERS),
                            ("ledger", LEDGER)):
        query(engine, call, f"unmoved {name}", statement)

    # -- godown to hub, moving the stock --------------------------------------------------------
    call("move stock", "PATCH", PATCH, json={
        "warehouseMode": "hub", "hubPharmacyId": places["p1"], "moveGodownStockToHub": True,
        "loyaltyEnabled": False})
    for name, statement in (("balances", BALANCES), ("transfers", TRANSFERS),
                            ("ledger", LEDGER), ("medicines", MEDICINES),
                            ("counters", COUNTERS)):
        query(engine, call, f"moved {name}", statement)
    _after(call, engine, "hub")
    call("settings", "GET", PATCH)

    # -- hub to hub, to godown, to off -----------------------------------------------------------
    call("same hub", "PATCH", PATCH, json={"hubPharmacyId": places["p1"]})
    execute(engine, 'INSERT INTO pharmacy_requisitions ("tenantId", code, "pharmacyId",'
                    ' "branchId", "sourceType", "sourcePharmacyId", status) VALUES (:t, \'R-1\','
                    ' :p2, :b, \'pharmacy\', :p1, \'Submitted\')', t=tenant, p1=places["p1"],
            p2=places["p2"], b=clinic["branch"])
    call("hub change blocked", "PATCH", PATCH, json={"hubPharmacyId": places["p2"]})
    call("hub to off blocked", "PATCH", PATCH, json={"warehouseManagementEnabled": False})
    execute(engine, "UPDATE pharmacy_requisitions SET status = 'Fulfilled' WHERE \"tenantId\" = :t",
            t=tenant)
    execute(engine, 'INSERT INTO pharmacy_dispatch_notes ("tenantId", code, kind, "sourceType",'
                    ' "sourcePharmacyId", "destinationType", "destinationPharmacyId", status)'
                    ' VALUES (:t, \'D-1\', \'return\', \'pharmacy\', :p2, \'pharmacy\', :p1,'
                    ' \'In Transit\')', t=tenant, p1=places["p1"], p2=places["p2"])
    call("hub change blocked by return", "PATCH", PATCH, json={"hubPharmacyId": places["p2"]})
    execute(engine, "UPDATE pharmacy_dispatch_notes SET status = 'Received' WHERE"
                    ' "tenantId" = :t', t=tenant)
    call("hub change", "PATCH", PATCH, json={"hubPharmacyId": places["p2"]})
    _after(call, engine, "second hub")
    call("hub to godown", "PATCH", PATCH, json={"warehouseMode": "godown"})
    _after(call, engine, "godown again")
    call("godown to off now", "PATCH", PATCH, json={"warehouseManagementEnabled": False})
    _after(call, engine, "off")
    call("off to hub", "PATCH", PATCH, json={"warehouseManagementEnabled": True,
                                             "warehouseMode": "hub",
                                             "hubPharmacyId": places["p2"]})
    call("hub to off", "PATCH", PATCH, json={"enableMultiplePharmacies": False})
    _after(call, engine, "hub off")
    query(engine, call, "journal", JOURNAL)

    # -- a second clinic: the godown rules ----------------------------------------------------------
    tenant2 = other["tenant"]
    p2 = _places(engine, other)
    first = support.insert(engine, "pharmacy_warehouses", tenantId=tenant2, name="Closed Godown",
                           code="W-OLD", isActive=False, isDefault=True)
    second = support.insert(engine, "pharmacy_warehouses", tenantId=tenant2, name="Godown Two",
                            code="W-TWO", isActive=True)
    execute(engine, "UPDATE pharmacy_locations SET \"stockMode\" = 'fed', \"warehouseId\" = :w"
                    ' WHERE id = :i', w=second, i=p2["p2"])
    side("create settings", "GET", PATCH)
    execute(engine, 'UPDATE pharmacy_pos_settings SET "defaultWarehouseId" = :w WHERE'
                    ' "tenantId" = :t', w=first, t=tenant2)
    side("godown with a closed default", "PATCH", PATCH, json={
        "enableMultiplePharmacies": True, "defaultPharmacyId": p2["p1"],
        "warehouseManagementEnabled": True, "warehouseMode": "godown"})
    _after(side, engine, "second godown")
    execute(engine, "UPDATE pharmacy_warehouses SET \"isActive\" = false WHERE \"tenantId\" = :t",
            t=tenant2)
    side("godown to off", "PATCH", PATCH, json={"warehouseManagementEnabled": False})
    side("off to godown with none open", "PATCH", PATCH, json={
        "warehouseManagementEnabled": True, "warehouseMode": "godown"})
    _after(side, engine, "first godown made")
    execute(engine, "UPDATE pharmacy_warehouses SET \"isActive\" = false WHERE \"tenantId\" = :t",
            t=tenant2)
    side("godown to off again", "PATCH", PATCH, json={"warehouseManagementEnabled": False})
    side("off to godown name taken", "PATCH", PATCH, json={
        "warehouseManagementEnabled": True, "warehouseMode": "godown"})
    _after(side, engine, "second godown made")
    live = support.insert(engine, "pharmacy_stock_transfers", tenantId=tenant2, code="T-1",
                          medicineId=support.medicine(engine, tenant2, "Med", "M-9"),
                          batchId=support.insert(engine, "pharmacy_medicine_batches",
                                                 tenantId=tenant2, batchNo="X",
                                                 expiryDate="2030-01-01", stockQty=1,
                                                 medicineId=support.medicine(
                                                     engine, tenant2, "Med2", "M-10")),
                          destinationPharmacyId=p2["p1"], quantity=1, createdBy=other["users"][
                              "director"], status="In Transit")
    side("godown with a transfer on the road", "PATCH", PATCH, json={
        "warehouseManagementEnabled": False})
    execute(engine, "UPDATE pharmacy_stock_transfers SET status = 'Received' WHERE id = :i",
            i=live)
    work = support.insert(engine, "pharmacy_requisitions", tenantId=tenant2, code="R-9",
                          pharmacyId=p2["p1"], branchId=other["branch"], sourceType="warehouse",
                          sourceWarehouseId=second, status="Approved")
    side("godown with an open requisition", "PATCH", PATCH, json={
        "warehouseManagementEnabled": False})
    execute(engine, "UPDATE pharmacy_requisitions SET status = 'Cancelled' WHERE id = :i", i=work)
    support.insert(engine, "pharmacy_dispatch_notes", tenantId=tenant2, code="D-9",
                   sourceType="warehouse", sourceWarehouseId=second, destinationType="pharmacy",
                   destinationPharmacyId=p2["p1"], status="In Transit")
    side("godown with a dispatch on the road", "PATCH", PATCH, json={
        "warehouseManagementEnabled": False})
    execute(engine, "UPDATE pharmacy_dispatch_notes SET status = 'Received' WHERE"
                    ' "tenantId" = :t', t=tenant2)
    side("godown to off clean", "PATCH", PATCH, json={"warehouseManagementEnabled": False})
    _after(side, engine, "second off")
    query(engine, side, "second journal", JOURNAL)
    log = finish(call, engine, ("counters", COUNTERS))
    return log, side


@pytest.fixture(scope="module")
def app():
    return create_app(Settings(os.environ["TEST_DATABASE_URL"], scenario.SECRET, "soft",
                               frozenset({"klinivate.com"})))


def _whole(client, engine):
    log, side = run(client, engine)
    return json.dumps(json.loads(log) + [[f"2: {s}", st, b] for s, st, b in side.log])


@pytest.fixture(scope="module")
def ours(app):
    return steps(_whole(TestClient(app, raise_server_exceptions=False), app.state.engine))


def test_works(ours):
    for step in ("godown", "move stock", "hub change", "hub to godown", "godown to off now"):
        assert ours[step][0] in (200, 201), (step, ours[step])
    assert ours["moved transfers"][1], ours["moved transfers"]


def test_refuses(ours):
    for step in ("no mode", "godown to off", "move without hub", "hub change blocked"):
        assert ours[step][0] == 400, (step, ours[step])


def test_matches_nestjs(app, ours):
    if not os.environ.get("NEST_URL"):
        pytest.skip("NEST_URL not set")
    with httpx.Client(base_url=os.environ["NEST_URL"], timeout=120) as client:
        theirs = json.loads(_whole(client, app.state.engine))
    report = differences(theirs, ours)
    assert not report, report[:9000]

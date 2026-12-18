"""The `stock-takes` routes, against FastAPI and the live NestJS."""

import pytest

from tests import pharmacy_core as core
from tests.tenant_grants import grant
from tests.test_pharmacy_core_stores import stocked


def by_batch(sheet):
    return {x["batchNo"]: x["id"] for x in sheet["lines"]}


def ordered(value):
    """Lines come back in no fixed order: sort them before the two runs are compared."""
    if isinstance(value, dict):
        for key, inner in value.items():
            ordered(inner)
            if key == "lines" and isinstance(inner, list):
                inner.sort(key=lambda x: x["batchNo"])
    elif isinstance(value, (list, tuple)):
        for inner in value:
            ordered(inner)


def run(client, engine):
    clinic, other = core.clinic(engine), core.clinic(engine)
    grant(engine, clinic, {"pharmacy.inventory": ("stock",)}, "editor")
    call = core.Calls(client, clinic)
    medicine, _ = stocked(engine, clinic, "Arnica", "T1")
    second, _ = stocked(engine, clinic, "Bryonia", "T2", (("C1", "2028-03-31", 9),))
    core.sql(engine, """UPDATE pharmacy_medicines SET "rackLocation" = 'R-12' WHERE id = :i""",
             i=second)

    call("list empty", "GET", "/stock-takes")
    call("start bad", "POST", "/stock-takes", json={"warehouseId": "x", "rackFilter": "r" * 81,
                                                    "notes": 1, "zz": 1})
    call("start godown off", "POST", "/stock-takes", json={"warehouseId": core.new_id()})
    call("start both", "POST", "/stock-takes",
         json={"pharmacyId": core.new_id(), "departmentStoreId": core.new_id()})
    call("start missing store", "POST", "/stock-takes",
         json={"departmentStoreId": core.new_id()})
    rack = call("start rack", "POST", "/stock-takes", json={"rackFilter": " r-1 "})
    sheet = call("start", "POST", "/stock-takes", json={"notes": " monthly "})
    take, lines = sheet["id"], by_batch(sheet)
    counts = f"/stock-takes/{take}/counts"
    call("counts bad both", "PUT", "/stock-takes/x/counts", json={"lines": []})
    call("counts bad lines", "PUT", counts, json={"lines": [
        {"lineId": "x", "countedQty": -1, "reasonCode": "No", "notes": "n" * 501}],
        "submit": "y"})
    call("counts bad id", "PUT", "/stock-takes/x/counts",
         json={"lines": [{"lineId": lines["B1"], "countedQty": 1}]})
    call("counts missing", "PUT", f"/stock-takes/{core.new_id()}/counts",
         json={"lines": [{"lineId": lines["B1"], "countedQty": 1}]})
    call("counts stray line", "PUT", counts,
         json={"lines": [{"lineId": by_batch(rack)["C1"], "countedQty": 1}]})
    call("approve early", "POST", f"/stock-takes/{take}/approve")
    call("counts no reason", "PUT", counts, json={"submit": True, "lines": [
        {"lineId": lines["B1"], "countedQty": "37"}]})
    call("counts save", "PUT", counts, json={"lines": [
        {"lineId": lines["B1"], "countedQty": 37, "reasonCode": "Damage", "notes": " wet "},
        {"lineId": lines["B2"], "countedQty": 32, "reasonCode": "Counting Error"},
        {"lineId": lines["C1"], "countedQty": 9}]})
    call("counts clear reason", "PUT", counts, json={"lines": [
        {"lineId": lines["B1"], "countedQty": 37, "reasonCode": None}]})
    call("counts submit", "PUT", counts, json={"submit": True, "lines": [
        {"lineId": lines["B1"], "countedQty": 37, "reasonCode": "Breakage"}]})
    call("counts submitted", "PUT", counts,
         json={"lines": [{"lineId": lines["B1"], "countedQty": 37}]})
    call("list", "GET", "/stock-takes")
    call("list filtered", "GET", f"/stock-takes?status=Submitted&branchId={clinic['branch']}")
    call("list bad", "GET", "/stock-takes?status=x&branchId=1&zz=1")
    call("get", "GET", f"/stock-takes/{take}")
    call("get foreign", "GET", f"/stock-takes/{take}", clinic=other)
    call("get bad", "GET", "/stock-takes/x")
    call("approve own", "POST", f"/stock-takes/{take}/approve")
    call("approve bad id", "POST", "/stock-takes/x/approve")
    call("approve", "POST", f"/stock-takes/{take}/approve", who="editor")
    call("approve again", "POST", f"/stock-takes/{take}/approve", who="editor")
    call("cancel approved", "POST", f"/stock-takes/{take}/cancel", json={})
    call("cancel bad", "POST", "/stock-takes/x/cancel", json={"reason": "r" * 501})
    call("cancel", "POST", f"/stock-takes/{rack['id']}/cancel", json={"reason": " wrong rack "})
    call("cancel again", "POST", f"/stock-takes/{rack['id']}/cancel", json={})
    call("cancel foreign", "POST", f"/stock-takes/{rack['id']}/cancel", clinic=other, json={})
    call("forbidden", "GET", "/stock-takes/x", who="nobody")
    call("list end", "GET", "/stock-takes")
    call.rows(engine, "ledger",
              'SELECT type, "referenceType", "referenceCode", quantity, "previousStock",'
              ' "newStock", "unitPrice", reason, notes, "batchNo" FROM pharmacy_stock_transactions'
              ' WHERE "tenantId" = :t ORDER BY "batchNo", quantity')
    call.journal(engine)
    ordered(call.log)
    return call.log


@pytest.fixture(scope="module")
def app():
    return core.app_fixture()


@pytest.fixture(scope="module")
def ours(app):
    return core.results_of(run, app)


def test_works(ours):
    for step in ("start", "start rack", "counts save", "counts submit", "list", "get", "approve",
                 "cancel"):
        assert ours[step][0] in (200, 201), (step, ours[step])


def test_matches_nestjs(app, ours):
    core.compare(run, app, ours)

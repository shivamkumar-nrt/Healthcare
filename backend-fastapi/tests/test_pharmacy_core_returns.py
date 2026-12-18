"""Purchase returns, against FastAPI and the live NestJS."""

import pytest

from tests import pharmacy_core as core
from tests.test_pharmacy_core_stores import ledger, stocked
from tests.test_pharmacy_core_writeoffs import VOUCHERS


def run(client, engine):
    clinic, other = core.clinic(engine), core.clinic(engine)
    call = core.Calls(client, clinic)
    medicine, (first, second) = stocked(engine, clinic, "Arnica", "W1")
    core.sql(engine, 'UPDATE pharmacy_medicines SET "gstPercent" = 12, "hsnCode" = \'3004\''
                     " WHERE id = :i", i=medicine)
    supplier = core.add(engine, "pharmacy_suppliers", tenantId=clinic["tenant"], code="S1",
                        name="Acme", gstin="29ABCDE1234F1Z5", creditLimit=1000)
    gone = core.add(engine, "pharmacy_suppliers", tenantId=clinic["tenant"], code="S2",
                    name="Gone", isActive=False)
    base = "/purchase-returns"
    note = {"supplierId": supplier, "reason": "Damaged",
            "items": [{"batchId": first, "qty": "4"}]}

    call("empty", "GET", base)
    call("bad", "POST", base, json={"supplierId": "x", "reason": "No", "purchaseOrderId": 1,
                                    "supplierInvoiceNo": 1, "items": [], "notes": 1, "zz": 1})
    call("bad items", "POST", base,
         json={**note, "items": [{"batchId": "x", "qty": 0, "unitPrice": -1, "zz": 1}]})
    call("items not a list", "POST", base, json={**note, "items": "x"})
    call("inactive supplier", "POST", base, json={**note, "supplierId": gone})
    call("foreign", "POST", base, clinic=other, json=note)
    call("no batch", "POST", base,
         json={**note, "items": [{"batchId": core.new_id(), "qty": 1}]})
    call("too many", "POST", base, json={**note, "items": [{"batchId": first, "qty": 500}]})
    call("reader", "POST", base, who="reader", json=note)
    one = call("create", "POST", base, json={
        **note, "supplierInvoiceNo": " INV-1 ", "notes": " cracked ",
        "items": [{"batchId": first, "qty": "4", "unitPrice": 10},
                  {"batchId": second, "qty": 2, "unitPrice": 7.5}]})["id"]
    two = call("create two", "POST", base, json={**note, "reason": "Expired"})["id"]
    call("list", "GET", base)
    call("list filtered", "GET",
         f"{base}?status=Sent&supplierId={supplier}&dateFrom=2020-01-01&dateTo=2099-01-01")
    call("list bad", "GET", f"{base}?status=x&supplierId=1&dateFrom=soon&branchId=1")
    call("settle bad both", "POST", f"{base}/x/settle", json={"amount": "5"})
    call("settle bad id", "POST", f"{base}/x/settle", json={"amount": 5})
    call("settle missing", "POST", f"{base}/{core.new_id()}/settle", json={"amount": 5})
    call("settle foreign", "POST", f"{base}/{one}/settle", clinic=other, json={"amount": 5})
    call("settle too much", "POST", f"{base}/{one}/settle", json={"amount": 100000})
    call("settle", "POST", f"{base}/{one}/settle", json={"amount": 5.5})
    call("cancel settled", "POST", f"{base}/{one}/cancel", json={})
    call("cancel bad both", "POST", f"{base}/x/cancel", json={"reason": 1})
    call("cancel missing", "POST", f"{base}/{core.new_id()}/cancel", json={})
    call("cancel foreign", "POST", f"{base}/{two}/cancel", clinic=other, json={})
    call("cancel", "POST", f"{base}/{two}/cancel", json={"reason": " wrong batch "})
    call("cancel again", "POST", f"{base}/{two}/cancel", json={})
    call("settle all", "POST", f"{base}/{one}/settle", json={"amount": 56.1})
    call("list cancelled", "GET", f"{base}?status=Cancelled")
    ledger(call, engine)
    call.rows(engine, "vouchers", VOUCHERS)
    call.journal(engine)
    return ordered(call.log)


def ordered(value):
    """Lines of a note come back in no particular order."""
    if isinstance(value, (list, tuple)):
        values = [ordered(v) for v in value]
        if values and all(isinstance(v, dict) and "batchNo" in v for v in values):
            return sorted(values, key=lambda v: (v["batchNo"], str(v.get("quantity"))))
        if values and all(isinstance(v, dict) and "noteNumber" in v for v in values):
            return sorted(values, key=lambda v: v["noteNumber"])
        return values
    if isinstance(value, dict):
        return {k: ordered(v) for k, v in value.items()}
    return value


@pytest.fixture(scope="module")
def app():
    return core.app_fixture()


@pytest.fixture(scope="module")
def ours(app):
    return core.results_of(run, app)


def test_works(ours):
    for step in ("create", "create two", "list", "settle", "cancel", "settle all"):
        assert ours[step][0] in (200, 201), (step, ours[step])
    assert ours["vouchers"][1]


def test_matches_nestjs(app, ours):
    core.compare(run, app, ours)

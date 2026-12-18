"""Write-offs and stock adjustment requests, against FastAPI and the live NestJS."""

import re

import pytest

from tests import pharmacy_core as core
from tests.tenant_grants import grant
from tests.test_pharmacy_core_stores import ledger, stocked

VOUCHERS = ('SELECT v."voucherType", v."voucherNo", v.status, v.narration, v."referenceNo",'
            ' v."totalDebit", v."totalCredit", v."sourceType", v."sourceEvent", l."lineNo",'
            ' a."systemKey", l.debit, l.credit FROM pharmacy_vouchers v'
            ' JOIN pharmacy_voucher_lines l ON l."voucherId" = v.id'
            ' JOIN pharmacy_ledger_accounts a ON a.id = l."ledgerAccountId"'
            ' WHERE v."tenantId" = :t ORDER BY v."voucherNo", l."lineNo"')


def run(client, engine):
    clinic, other = core.clinic(engine), core.clinic(engine)
    grant(engine, clinic, {"pharmacy.inventory": ("expiry",)}, "reader")
    call = core.Calls(client, clinic)
    medicine, (first, second) = stocked(engine, clinic, "Arnica", "W1")
    other_medicine, (stray,) = stocked(engine, clinic, "Bryonia", "W2",
                                       (("C1", "2028-03-31", 9),))
    adjust = {"medicineId": medicine, "batchId": first, "direction": "decrease", "quantity": 3,
              "reasonCode": "Damage"}
    base = "/stock-adjustment-requests"

    call("adjust empty", "GET", base)
    call("adjust bad", "POST", base, json={"medicineId": "x", "direction": "up", "quantity": 0,
                                           "reasonCode": "No", "notes": 1, "approveNow": "y"})
    call("adjust other no note", "POST", base, json={**adjust, "reasonCode": "Other"})
    call("adjust stray batch", "POST", base, json={**adjust, "batchId": stray})
    made = call("adjust", "POST", base, json={**adjust, "quantity": "3", "notes": " broke "})["id"]
    up = call("adjust up", "POST", base,
              json={**adjust, "direction": "increase", "reasonCode": "Counting Error"})["id"]
    third = call("adjust third", "POST", base, json={**adjust, "quantity": 999})["id"]
    call("adjust list", "GET", base)
    call("adjust list filtered", "GET", f"{base}?status=Pending&branchId={clinic['branch']}")
    call("adjust list bad", "GET", f"{base}?status=x&branchId=1&zz=1")
    call("decide bad both", "POST", f"{base}/x/decide", json={"approve": "y"})
    call("decide bad id", "POST", f"{base}/x/decide", json={"approve": True})
    call("decide missing", "POST", f"{base}/{core.new_id()}/decide", json={"approve": True})
    call("decide foreign", "POST", f"{base}/{made}/decide", clinic=other, json={"approve": True})
    call("decide reader", "POST", f"{base}/{made}/decide", who="reader", json={"approve": False,
                                                                               "reason": " no "})
    call("decide again", "POST", f"{base}/{made}/decide", json={"approve": True})
    call("decide approve", "POST", f"{base}/{up}/decide", json={"approve": True})
    call("decide too much", "POST", f"{base}/{third}/decide", json={"approve": True})
    call("adjust now", "POST", base, json={**adjust, "approveNow": True})
    call("approval rule", "GET", "/write-offs/approval-rule")

    off = {"batchId": first, "quantity": 2, "reason": "Damaged"}
    call("write-offs empty", "GET", "/write-offs")
    call("write-off bad", "POST", "/write-offs",
         json={"batchId": "x", "quantity": 1.5, "reason": "No", "notes": 1, "zz": 1})
    call("write-off no batch", "POST", "/write-offs", json={**off, "batchId": core.new_id()})
    call("write-off too much", "POST", "/write-offs", json={**off, "quantity": 500})
    call("write-off both places", "POST", "/write-offs",
         json={**off, "warehouseId": core.new_id(), "pharmacyId": core.new_id()})
    w1 = call("write-off", "POST", "/write-offs", json={**off, "notes": " cracked "})["id"]
    w2 = call("write-off two", "POST", "/write-offs",
              json={**off, "batchId": second, "reason": "Expired"})["id"]
    w3 = call("write-off reader", "POST", "/write-offs", who="reader", json=off)["id"]
    call("write-off decide bad", "POST", "/write-offs/x/decide", json={})
    call("reject no reason", "POST", f"/write-offs/{w2}/decide", json={"approve": False})
    call("reject missing", "POST", f"/write-offs/{core.new_id()}/decide", json={"approve": True})
    call("reject", "POST", f"/write-offs/{w2}/decide",
         json={"approve": False, "reason": " found it "})
    call("approve rejected", "POST", f"/write-offs/{w2}/decide", json={"approve": True})
    call("approve foreign", "POST", f"/write-offs/{w1}/decide", clinic=other,
         json={"approve": True})
    call("approve", "POST", f"/write-offs/{w1}/decide", json={"approve": True})
    call("approve reader", "POST", f"/write-offs/{w3}/decide", who="reader",
         json={"approve": True})
    call("write-offs", "GET", "/write-offs")
    call("write-offs reader", "GET", "/write-offs?status=Approved", who="reader")
    call("write-offs dated", "GET",
         f"/write-offs?dateFrom=2020-01-01&dateTo=2099-01-01&branchId={clinic['branch']}")
    call("write-offs bad", "GET", "/write-offs?status=x&dateFrom=soon&zz=1")
    ledger(call, engine)
    call.rows(engine, "vouchers", VOUCHERS)
    call.journal(engine)
    return stable(call.log)


def stable(value):
    """The addresses of the seeded users differ between the two runs."""
    if isinstance(value, (list, tuple)):
        return [stable(v) for v in value]
    if isinstance(value, dict):
        return {k: stable(v) for k, v in value.items()}
    return re.sub(r"-[0-9a-f]{8,}@", "@", value) if isinstance(value, str) else value


@pytest.fixture(scope="module")
def app():
    return core.app_fixture()


@pytest.fixture(scope="module")
def ours(app):
    return core.results_of(run, app)


def test_works(ours):
    for step in ("adjust", "adjust list", "decide approve", "adjust now", "write-off", "reject",
                 "approve", "write-offs"):
        assert ours[step][0] in (200, 201), (step, ours[step])
    assert ours["vouchers"][1]


def test_matches_nestjs(app, ours):
    core.compare(run, app, ours)

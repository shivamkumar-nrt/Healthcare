"""COD remittances, alone and against NestJS. Setup: see test_tax_rates.py."""

import uuid

import pytest
from sqlalchemy import text

from tests.pharmacy_support import Recorder, clinic, insert
from tests.test_pharmacy_operations import sale
from tests.test_tax_rates import app, pytestmark  # noqa: F401
from tests.util_d import assert_same_as_nest, both


def run(client, engine):
    found = clinic(engine)
    t, main = found["tenant"], found["branch"]
    courier = insert(engine, "pharmacy_couriers", tenantId=t, name="Delhivery", code="DL",
                     trackingUrlTemplate="https://x.example.com/{awb}", supportsCod=True)
    other = insert(engine, "pharmacy_couriers", tenantId=t, name="Other", code="OT",
                   trackingUrlTemplate="https://x.example.com/{awb}")
    gone = insert(engine, "pharmacy_couriers", tenantId=t, name="Gone", code="GN",
                  trackingUrlTemplate="https://x.example.com/{awb}")

    def parcel(n, cod, due, courier_id=courier, status="delivered", mode="courier", **extra):
        bill = sale(engine, found, f"POS-{n}", branchId=main, paidAmount=100 - due, dueAmount=due,
                    paymentStatus="Partial", invoiceNumber=f"INV-{n}")
        return insert(engine, "pharmacy_deliveries", tenantId=t, branchId=main, code=f"DEL-{n}",
                      saleId=bill, recipientName=f"R{n}", address="1 Road", mode=mode,
                      courierId=courier_id, shipmentStatus=status, codAmount=cod,
                      awbNumber=f"AWB{n}", createdByUserId=found["users"]["director"],
                      deliveredAt=f"2026-01-0{n} 10:00:00", **extra)

    a, b, c = parcel(1, 100, 100), parcel(2, 50, 50), parcel(3, 80, 30)
    notyet = parcel(4, 20, 20, status="in_transit")
    wrong = parcel(5, 20, 20, courier_id=other)
    nocod = parcel(6, 0, 20)
    call = Recorder(client, "/api/v1/pharmacy", found)
    missing = str(uuid.uuid4())
    R = "/cod-remittances"
    base = {"courierId": courier, "remittanceRef": " UTR123 ", "remittedOn": "2026-02-01"}

    # The books must exist for the remittance's Receipt voucher to be posted.
    call("open the books", "POST", "/accounting/auto-posting/run", json={})
    call("summary", "GET", R + "/outstanding")
    call("summary faults", "GET", R + "/outstanding?branchId=x&zz=1")
    call("summary branch", "GET", R + f"/outstanding?branchId={found['north']}")
    call("outstanding", "GET", f"/couriers/{courier}/cod-outstanding")
    call("outstanding bad id", "GET", "/couriers/abc/cod-outstanding?branchId=x")
    call("outstanding missing", "GET", f"/couriers/{missing}/cod-outstanding")
    call("outstanding none", "GET", f"/couriers/{other}/cod-outstanding?branchId={main}")
    call("empty list", "GET", R)
    call("record empty", "POST", R, json={})
    call("record types", "POST", R, json={
        "courierId": 1, "remittanceRef": "ab", "remittedOn": "x", "mode": "cash",
        "bankLedgerId": "y", "notes": 2, "lines": [{}, {"deliveryId": "z", "amountRemitted": -1.234},
                                                  3], "zz": 1})
    call("record no lines", "POST", R, json={**base, "lines": []})
    call("record too many", "POST", R, json={**base, "lines": [
        {"deliveryId": missing, "amountRemitted": 1}] * 301})
    line = {"deliveryId": a, "amountRemitted": 100}
    call("record future", "POST", R, json={**base, "remittedOn": "2099-01-01", "lines": [line]})
    call("record no courier", "POST", R, json={**base, "courierId": missing, "lines": [line]})
    call("record bad bank", "POST", R, json={**base, "bankLedgerId": missing, "lines": [line]})
    group_bank = insert(engine, "pharmacy_ledger_accounts", tenantId=t, name="Cash", group="Cash",
                        code="C1") if False else None
    call("record problems", "POST", R, json={**base, "lines": [
        line, line, {"deliveryId": missing, "amountRemitted": 1},
        {"deliveryId": notyet, "amountRemitted": 1}, {"deliveryId": wrong, "amountRemitted": 1},
        {"deliveryId": nocod, "amountRemitted": 1}, {"deliveryId": b, "amountRemitted": 60},
        {"deliveryId": c, "amountRemitted": 40}]})
    call("record zero", "POST", R, json={**base, "lines": [{"deliveryId": a, "amountRemitted": 0}]})
    call("record clerk", "POST", R, who="clerk", json={**base, "lines": [line]})
    call("record", "POST", R, json={**base, "mode": "UPI", "notes": " ok ", "lines": [
        line, {"deliveryId": c, "amountRemitted": 25}]})
    call("record again", "POST", R, json={**base, "lines": [line]})
    call("record dup ref", "POST", R, json={**base, "remittanceRef": "utr123",
                                            "lines": [{"deliveryId": b, "amountRemitted": 50}]})
    call("record short", "POST", R, json={**base, "remittanceRef": "UTR456", "remittedOn": "2026-02-03",
                                          "lines": [{"deliveryId": b, "amountRemitted": 30}]})
    call("summary after", "GET", R + "/outstanding")
    call("outstanding after", "GET", f"/couriers/{courier}/cod-outstanding")
    first = call("list", "GET", R)
    call("list sorted", "GET", R + "?sortBy=amount:ASC&limit=1&page=2")
    call("list filtered", "GET", R + f"?status=Short&courierId={courier}&from=2026-02-02"
                                     "&to=2026-02-28&search=utr")
    call("list faults", "GET", R + "?status=x&courierId=1&from=q&limit=0&zz=1")
    call("detail", "GET", f"{R}/{first['data'][0]['id']}")
    call("detail bad", "GET", f"{R}/abc")
    call("detail missing", "GET", f"{R}/{missing}")
    for step, method, path in (("summary", "GET", R + "/outstanding"), ("record", "POST", R),
                               ("list", "GET", R)):
        call(f"no permission {step}", method, path, json={}, who="nobody")
    stranger = Recorder(client, "/api/v1/pharmacy", clinic(engine), names=call.names)
    stranger("foreign outstanding", "GET", f"/couriers/{courier}/cod-outstanding")
    stranger("foreign detail", "GET", f"{R}/{first['data'][0]['id']}")
    stranger("foreign record", "POST", R, json={**base, "lines": [line]})
    call.raw += stranger.raw
    with engine.connect() as cn:
        for step, sql in (
            ("sales", 'SELECT code, "paidAmount"::float8, "dueAmount"::float8, "paymentStatus"::text'
                      ' FROM pharmacy_pos_sales WHERE "tenantId" = :t ORDER BY code'),
            ("tenders", 'SELECT method, amount::float8, "referenceNo", "collectedOn"::text,'
                        ' "codRemittanceId" IS NOT NULL FROM pharmacy_pos_sale_payments'
                        ' WHERE "tenantId" = :t ORDER BY amount'),
            ("parcels", 'SELECT code, "codCollected" FROM pharmacy_deliveries WHERE "tenantId" = :t'
                        ' ORDER BY code'),
            ("vouchers", 'SELECT v."voucherType"::text, v."voucherNo", v.status::text,'
                         ' v."sourceType"::text, v."sourceEvent", v."totalDebit"::float8,'
                         ' v."totalCredit"::float8, v.narration, v."referenceNo" FROM'
                         ' pharmacy_vouchers v WHERE v."tenantId" = :t AND v."sourceType"::text'
                         ' = \'COD Remittance\' ORDER BY v."voucherNo"'),
            ("journal", 'SELECT action::text, "entityType", "oldData", "newData" FROM'
                        ' activity_logs WHERE "tenantId" = :t ORDER BY "createdAt", action')):
            call.note(step, [list(r) for r in cn.execute(text(sql), {"t": t}).all()])
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return both(app, run)


def test_cod_remittance(results):
    for step in ("summary", "outstanding", "list", "detail"):
        assert results[step][0] == 200, (step, results[step])
    assert results["record"][0] == 201, results["record"]
    assert results["record short"][0] == 201, results["record short"]
    assert results["summary"][1]["data"]
    assert results["record"][1]["data"]["voucherNo"], results["record"]
    assert results["vouchers"][1], results["vouchers"]


def test_same_responses_as_nestjs(app, results):  # noqa: F811
    assert_same_as_nest(app, run, results)

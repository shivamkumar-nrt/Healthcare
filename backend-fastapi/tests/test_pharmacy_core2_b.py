"""Supplier bills and payables, sales, conversion and closing-stock reports, against NestJS."""

import pytest

from tests.pharmacy_core import app_fixture, compare, results_of
from tests.pharmacy_support import Recorder, clinic, insert, medicine
from tests.test_pharmacy_core2_a import seed

BASE = "/api/v1/pharmacy"


@pytest.fixture(scope="module")
def app():
    return app_fixture()


def run(client, engine):
    c, other = clinic(engine), clinic(engine)
    s = seed(engine, c)
    t, director = c["tenant"], c["users"]["director"]
    s2 = insert(engine, "pharmacy_suppliers", tenantId=t, code="S2", name="Other",
                gstin="29ABCDE1234F1Z5")
    insert(engine, "pharmacy_gst_profiles", tenantId=t, legalName="Clinic", stateCode="27")
    for code, supplier, number, day, due, total, paid, status, discount in (
            ("B1", s["supplier"], "I-1", "2026-01-05", "2026-02-05", 100, 0, "Unpaid", 0),
            ("B2", s["supplier"], "I-2", "2026-03-10", "2030-01-01", 250.5, 50, "Partially Paid", 9),
            ("B3", s2, "I-3", "2026-03-11", None, 80, 0, "Unpaid", 0),
            ("B4", s2, "I-4", "2026-03-12", "2026-03-20", 60, 60, "Paid", 0),
            ("B5", s2, "I-5", "2026-03-13", "2026-03-20", 70, 0, "Cancelled", 0),
            ("B6", s2, "GRN-2", "2026-03-13", "2026-03-20", 5, 5, "Paid", 0)):
        insert(engine, "pharmacy_supplier_bills", tenantId=t, code=code, supplierId=supplier,
               supplierBillNo=number, billDate=day, dueDate=due, subtotal=total + discount,
               discountAmount=discount, taxableValue=total, totalAmount=total, paidAmount=paid,
               status=status, createdBy=director, notes="n")
    insert(engine, "pharmacy_supplier_payments", tenantId=t, code="PAY-1",
           supplierId=s["supplier"], paymentDate="2026-03-15", method="Cash", amount=50,
           createdBy=director)
    for number, supplier, status, total, settled in (("DN-1", s["supplier"], "Sent", 30, 5),
                                                     ("DN-2", s2, "Settled", 10, 10)):
        insert(engine, "pharmacy_purchase_returns", tenantId=t, noteNumber=number,
               financialYear="2025-26", noteDate="2026-03-14", supplierId=supplier, status=status,
               totalAmount=total, settledAmount=settled, createdByUserId=director)
    order = insert(engine, "pharmacy_purchase_orders", tenantId=t, code="PO-1",
                   supplierId=s["supplier"], orderDate="2026-02-01", status="Received",
                   receivedDate="2026-02-09", createdBy=director)
    order2 = insert(engine, "pharmacy_purchase_orders", tenantId=t, code="PO-2", supplierId=s2,
                    orderDate="2026-02-03", status="Draft", createdBy=director)
    for po, price, gst in ((order, 10, 12), (order2, 13, 5)):
        insert(engine, "pharmacy_purchase_order_items", tenantId=t, purchaseOrderId=po,
               medicineId=s["m1"], medicineName="Aspirin", qty=10, receivedQty=10,
               unitPrice=price, gstPercent=gst, amount=price * 10)
    for code, supplier, invoice, day, value in (("GRN-1", s2, "X-9", "2026-03-01", 200),
                                                ("GRN-2", s2, None, "2026-03-02", 40),
                                                ("GRN-3", s["supplier"], "i-1 ", "2026-03-03", 1)):
        receipt = insert(engine, "pharmacy_goods_receipts", tenantId=t, code=code,
                         supplierId=supplier, receiptDate=day, supplierInvoiceNo=invoice,
                         totalValue=value)
        insert(engine, "pharmacy_goods_receipt_items", tenantId=t, goodsReceiptId=receipt,
               medicineId=s["m1"], medicineName="Aspirin", amount=value, gstPercent=12)
    appointment_free = None
    insert(engine, "pharmacy_stock_transactions", tenantId=t, medicineId=s["m1"],
           batchId=s["b1"], batchNo="B-1", code="ST-1", createdBy=director, type=first_value(engine, "pharmacy_stock_tx_type_enum"),
           quantity=15, previousStock=25, newStock=40, transactionDate="2026-04-10 10:00:00")
    call = Recorder(client, BASE, c, {v: f"<{k}>" for k, v in s.items() if v})
    call.names.update({s2: "<s2>", order: "<po>"})
    stranger = other_headers(other)
    missing = "00000000-0000-4000-8000-000000000000"

    call("bills", "GET", "/supplier-bills")
    call("bills filtered", "GET", f"/supplier-bills?supplierId={s2}&status=Unpaid"
                                  "&dateFrom=2026-03-01&dateTo=2026-03-31")
    call("bills open", "GET", "/supplier-bills?outstandingOnly=true")
    call("bills closed", "GET", "/supplier-bills?outstandingOnly=false")
    call("bills bad", "GET", "/supplier-bills?status=X&supplierId=1&dateFrom=a&q=2")
    call("bills foreign", "GET", "/supplier-bills", who=stranger)
    call("bills clerk", "GET", "/supplier-bills", who="clerk")
    call("unbilled", "GET", "/payables/unbilled-receipts")
    call("unbilled foreign", "GET", "/payables/unbilled-receipts", who=stranger)
    call("due", "GET", "/payables/due-schedule?asOfDate=2026-03-18")
    call("due one", "GET", f"/payables/due-schedule?asOfDate=2026-03-18&withinDays=365&supplierId={s2}")
    call("due now", "GET", "/payables/due-schedule")
    call("due bad", "GET", "/payables/due-schedule?withinDays=0&asOfDate=x&supplierId=y")
    call("ageing", "GET", "/payables/ageing?asOfDate=2026-04-20")
    call("ageing one", "GET", f"/payables/ageing?supplierId={s['supplier']}")
    call("ageing bad", "GET", "/payables/ageing?asOfDate=x&q=1")
    statement = f"/suppliers/{s['supplier']}/statement"
    call("statement", "GET", f"{statement}?dateFrom=2026-03-01&dateTo=2026-03-31")
    call("statement all", "GET", f"{statement}?dateFrom=2020-01-01&dateTo=2030-01-01")
    call("statement bad both", "GET", "/suppliers/x/statement?dateFrom=a")
    call("statement bad id", "GET", "/suppliers/x/statement?dateFrom=2026-01-01&dateTo=2026-01-02")
    call("statement missing", "GET",
         f"/suppliers/{missing}/statement?dateFrom=2026-01-01&dateTo=2026-01-02")
    call("statement foreign", "GET", f"{statement}?dateFrom=2026-01-01&dateTo=2026-01-02",
         who=stranger)
    call("variance", "GET", "/payables/rate-variance")

    period = "dateFrom=2026-03-01&dateTo=2026-03-31"
    for group in ("item", "category", "operator", "tender", "doctor", "patient", "day", "month",
                  "branch", "department", "manufacturer"):
        call(f"sales {group}", "GET", f"/reports/sales?{period}&groupBy={group}")
    call("sales company", "GET", f"/reports/sales?{period}&manufacturer=%20m%20")
    call("sales none", "GET", f"/reports/sales?{period}&branchId={c['north']}")
    call("sales clerk", "GET", f"/reports/sales?{period}", who="clerk")
    call("sales bad", "GET", "/reports/sales?groupBy=x&branchId=1")
    call("rx empty", "GET", f"/reports/rx-conversion?{period}")
    call("rx bad", "GET", "/reports/rx-conversion?branchId=1")
    call("closing", "GET", "/reports/closing-stock?asOfDate=2026-04-01")
    call("closing today", "GET", "/reports/closing-stock?asOfDate=2030-01-01")
    call("closing branch", "GET", f"/reports/closing-stock?asOfDate=2030-01-01&branchId={c['branch']}")
    call("closing bad", "GET", "/reports/closing-stock?branchId=1")
    call("closing foreign", "GET", "/reports/closing-stock?asOfDate=2030-01-01", who=stranger)
    return call.log


def other_headers(found):
    return scenario.headers(found, "director")


def first_value(engine, enum):
    with engine.connect() as conn:
        return conn.execute(text(f"SELECT (enum_range(null::{enum}))[1]::text")).scalar()


from sqlalchemy import text  # noqa: E402

from tests import scenario  # noqa: E402


@pytest.fixture(scope="module")
def ours(app):
    return results_of(run, app)


def test_reaches_the_routes(ours):
    for step in ("bills", "unbilled", "due", "ageing", "statement", "variance", "sales item",
                 "rx empty", "closing"):
        assert ours[step][0] == 200, (step, ours[step])


def test_matches_nest(app, ours):
    compare(run, app, ours)

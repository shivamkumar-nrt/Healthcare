"""Payments register and purchase three-way match, alone and against NestJS."""

import uuid

import pytest

from tests.pharmacy_support import Recorder, clinic, insert, medicine
from tests.test_pharmacy_operations import sale
from tests.test_tax_rates import app, pytestmark  # noqa: F401
from tests.util_d import assert_same_as_nest, both

P = "/pos/payments"
RANGE = "dateFrom=2026-03-01&dateTo=2026-03-31"


def payments(engine, found):
    t, main, north = found["tenant"], found["branch"], found["north"]
    director, checker = found["users"]["director"], found["users"]["checker"]
    one = sale(engine, found, "POS-1", branchId=main, invoiceNumber="INV-1",
               invoiceDate="2026-03-10")
    two = sale(engine, found, "POS-2", branchId=north, invoiceNumber="INV-2",
               invoiceDate="2026-03-12", createdBy=checker)
    adj = sale(engine, found, "POS-3", branchId=main, invoiceNumber="INV-3", kind="Adjustment",
               invoiceDate="2026-03-14")
    old = sale(engine, found, "POS-4", branchId=main, invoiceNumber="INV-4",
               invoiceDate="2026-02-10")

    def tender(bill, method, amount, **extra):
        insert(engine, "pharmacy_pos_sale_payments", tenantId=t, saleId=bill, method=method,
               amount=amount, **extra)

    tender(one, "Cash", 101.5, createdByUserId=director)
    tender(one, "Card", 60.25, referenceNo="CARD-1", createdByUserId=checker)
    tender(two, "UPI", 40, entryType="Collection", collectedOn="2026-03-16", referenceNo="U1")
    tender(two, "Cash", 33, entryType="Refund", collectedOn="2026-03-17", createdByUserId=director)
    tender(adj, "Online", 22.75, createdByUserId=director)
    tender(old, "Cash", 77, collectedOn="2026-03-18")
    tender(old, "Cash", 55)

    def note(number, day, refunded, method, **extra):
        return insert(engine, "pharmacy_credit_notes", tenantId=t, noteNumber=number,
                      financialYear="2025-26", noteDate=day, branchId=main, saleId=one,
                      originalInvoiceNumber="INV-1", customerName="Ann", refundedAmount=refunded,
                      refundMethod=method, createdByUserId=director, **extra)

    first = note("CN-1", "2026-03-19", 35, "Cash")
    insert(engine, "pharmacy_credit_note_refunds", tenantId=t, creditNoteId=first, amount=25,
           method="cash", refundedOn="2026-03-20", createdByUserId=checker)
    insert(engine, "pharmacy_credit_note_refunds", tenantId=t, creditNoteId=first, amount=10,
           method="UPI", refundedOn="2026-03-21")
    note("CN-2", "2026-03-22", 15, "card")
    note("CN-3", "2026-03-23", 0, "Cash")


def purchases(engine, found):
    t, director = found["tenant"], found["users"]["director"]
    supplier = insert(engine, "pharmacy_suppliers", tenantId=t, name="Acme", code="S1")
    other = insert(engine, "pharmacy_suppliers", tenantId=t, name="Beta", code="S2")
    para = medicine(engine, t, "Para", "M1", purchaseUnitLabel="Strip", salesUnitLabel="Tablet",
                    unitsPerPurchaseUnit=10)
    amox = medicine(engine, t, "Amox", "M2")
    cef = medicine(engine, t, "Cef", "M3")

    def order(code, day, status, lines, supplier_id=supplier):
        po = insert(engine, "pharmacy_purchase_orders", tenantId=t, supplierId=supplier_id,
                    code=code, orderDate=day, status=status, createdBy=director)
        for medicine_id, name, qty, price, gst in lines:
            insert(engine, "pharmacy_purchase_order_items", tenantId=t, purchaseOrderId=po,
                   medicineId=medicine_id, medicineName=name, qty=qty, unitPrice=price,
                   gstPercent=gst, amount=qty * price)
        return po

    def receipt(code, day, total, lines, po=None, invoice=None, supplier_id=supplier):
        grn = insert(engine, "pharmacy_goods_receipts", tenantId=t, code=code, receiptDate=day,
                     supplierId=supplier_id, purchaseOrderId=po, supplierInvoiceNo=invoice,
                     totalValue=total)
        for medicine_id, name, qty, free, amount in lines:
            insert(engine, "pharmacy_goods_receipt_items", tenantId=t, goodsReceiptId=grn,
                   medicineId=medicine_id, medicineName=name, chargedQty=qty, freeQty=free,
                   unitPrice=amount / qty, amount=amount)
        return grn

    def bill(code, day, number, taxable, tax, po=None, status="Unpaid", supplier_id=supplier):
        return insert(engine, "pharmacy_supplier_bills", tenantId=t, code=code, billDate=day,
                      supplierId=supplier_id, supplierBillNo=number, purchaseOrderId=po,
                      taxableValue=taxable, cgstAmount=tax / 2, sgstAmount=tax / 2,
                      totalAmount=taxable + tax, status=status, createdBy=director)

    # Matched through the invoice number typed two ways; one receipt is older than the window.
    po1 = order("PO-1", "2026-03-01", "Received", [(para, "Para", 10, 10, 12), (amox, "Amox", 5, 20, 5)])
    receipt("GRN-1", "2026-02-20", 200, [(para, "Para", 10, 0, 100), (amox, "Amox", 5, 1, 100)],
            po=po1, invoice="ACM/1188")
    bill("BILL-1", "2026-03-05", "acm 1188", 200, 17)
    # Short delivery, billed right: partiallyReceived; a rate difference on one line.
    po2 = order("PO-2", "2026-03-02", "Partially Received", [(para, "Para", 20, 10, 12), (cef, "Cef", 4, 50, 18)])
    receipt("GRN-2", "2026-03-08", 130, [(para, "Para", 10, 0, 110), (cef, "Cef", 4, 0, 20)], po=po2)
    bill("BILL-2", "2026-03-09", "B-2", 130, 15.6, po=po2)
    # Over and under billed.
    po3 = order("PO-3", "2026-03-03", "Received", [(para, "Para", 10, 10, 12)])
    receipt("GRN-3", "2026-03-10", 100, [(para, "Para", 10, 0, 100)], po=po3, invoice="X3")
    bill("BILL-3", "2026-03-11", "X3", 150, 12)
    po4 = order("PO-4", "2026-03-04", "Received", [(amox, "Amox", 5, 20, 5)])
    receipt("GRN-4", "2026-03-12", 100, [(amox, "Amox", 5, 0, 100)], po=po4, invoice="X4")
    bill("BILL-4", "2026-03-13", "X4", 60, 3)
    # Tax out of tolerance only.
    po5 = order("PO-5", "2026-03-05", "Received", [(amox, "Amox", 5, 20, 5)])
    receipt("GRN-5", "2026-03-14", 100, [(amox, "Amox", 5, 0, 100)], po=po5, invoice="X5")
    bill("BILL-5", "2026-03-15", "X5", 100, 9)
    # Unbilled, missing invoice number, bill without a receipt, a cancelled bill.
    receipt("GRN-6", "2026-03-16", 80, [(cef, "Cef", 2, 0, 80)], invoice="Z-6")
    receipt("GRN-7", "2026-03-17", 90, [(cef, "Cef", 3, 0, 90)])
    bill("BILL-8", "2026-03-18", "LONELY", 70, 7)
    bill("BILL-9", "2026-03-19", "GONE", 70, 7, status="Cancelled")
    # Another supplier, same invoice number as an Acme paper: not the same paper.
    receipt("GRN-10", "2026-03-20", 50, [(cef, "Cef", 1, 0, 50)], invoice="Z-6", supplier_id=other)
    bill("BILL-10", "2026-03-21", "z6", 50, 0, supplier_id=other)
    return supplier, other


def run(client, engine):
    found = clinic(engine)
    payments(engine, found)
    supplier, other = purchases(engine, found)
    call = Recorder(client, "/api/v1/pharmacy", found)
    missing = str(uuid.uuid4())
    director = found["users"]["director"]
    S, C = P + "/summary", "/reports/purchase-checking"

    call("payments", "GET", f"{P}?{RANGE}")
    call("payments default window", "GET", P)
    call("payments by amount", "GET", f"{P}?{RANGE}&sortBy=amount&sortOrder=ASC")
    call("payments by amount desc", "GET", f"{P}?{RANGE}&sortBy=amount")
    call("payments date asc", "GET", f"{P}?{RANGE}&sortOrder=ASC")
    call("payments limit", "GET", f"{P}?{RANGE}&limit=4")
    call("payments method", "GET", f"{P}?{RANGE}&method=Cash")
    call("payments method upi", "GET", f"{P}?{RANGE}&method=UPI")
    call("payments entry", "GET", f"{P}?{RANGE}&entryType=Return refund")
    call("payments entry refund", "GET", f"{P}?{RANGE}&entryType=Refund")
    call("payments operator", "GET", f"{P}?{RANGE}&operatorId={director}")
    call("payments branch", "GET", f"{P}?{RANGE}&branchId={found['north']}")
    call("payments main branch", "GET", f"{P}?{RANGE}&branchId={found['branch']}")
    call("payments pharmacy", "GET", f"{P}?{RANGE}&pharmacyId={missing}")
    call("payments clerk", "GET", f"{P}?{RANGE}", who="clerk")
    call("payments clerk foreign branch", "GET", f"{P}?{RANGE}&branchId={found['branch']}",
         who="clerk")
    call("payments faults", "GET", f"{P}?dateFrom=x&dateTo=y&method=Cheque&entryType=q"
                                   "&operatorId=1&branchId=2&pharmacyId=3&sortBy=z&sortOrder=up"
                                   "&limit=0&zz=1")
    call("payments limit high", "GET", f"{P}?limit=501")
    call("payments limit text", "GET", f"{P}?limit=abc")
    call("payments limit decimal", "GET", f"{P}?limit=1.5")
    call("payments iso datetime", "GET", f"{P}?dateFrom=2026-03-01T00:00:00Z&dateTo=2026-03-31")
    call("payments only to", "GET", f"{P}?dateTo=2026-03-31")
    call("payments bad calendar", "GET", f"{P}?dateTo=2026-02-30")
    call("summary", "GET", f"{S}?{RANGE}")
    call("summary default window", "GET", S)
    call("summary method", "GET", f"{S}?{RANGE}&method=Card")
    call("summary entry", "GET", f"{S}?{RANGE}&entryType=Return refund")
    call("summary operator", "GET", f"{S}?{RANGE}&operatorId={director}")
    call("summary branch", "GET", f"{S}?{RANGE}&branchId={found['branch']}")
    call("summary clerk", "GET", f"{S}?{RANGE}", who="clerk")
    call("summary faults", "GET", f"{S}?dateFrom=x&method=Cheque&entryType=q&operatorId=1"
                                 "&branchId=2&pharmacyId=3&limit=0&sortBy=z")

    call("checking", "GET", f"{C}?{RANGE}")
    call("checking default", "GET", C)
    call("checking supplier", "GET", f"{C}?{RANGE}&supplierId={other}")
    call("checking supplier acme", "GET", f"{C}?{RANGE}&supplierId={supplier}&limit=3")
    for status in ("matched", "unbilled", "overBilled", "underBilled", "billWithoutReceipt",
                   "partiallyReceived", "noInvoiceNo"):
        call(f"checking {status}", "GET", f"{C}?{RANGE}&status={status}")
    call("checking tolerance", "GET", f"{C}?{RANGE}&tolerancePercent=10&toleranceAmount=60")
    call("checking tight", "GET", f"{C}?{RANGE}&tolerancePercent=0&toleranceAmount=0")
    call("checking narrow", "GET", "/reports/purchase-checking?dateFrom=2026-03-12&dateTo=2026-03-13")
    call("checking clerk", "GET", f"{C}?{RANGE}", who="clerk")
    call("checking faults", "GET", f"{C}?dateFrom=x&dateTo=y&supplierId=1&status=z"
                                   "&tolerancePercent=11&toleranceAmount=1001&limit=0&zz=1")
    call("checking negatives", "GET", f"{C}?tolerancePercent=-1&toleranceAmount=-1&limit=501")
    call("checking text", "GET", f"{C}?tolerancePercent=a&toleranceAmount=b&limit=c")
    call("checking branch", "GET", f"{C}?{RANGE}&branchId={found['north']}")
    for step, path in (("payments", P), ("summary", S), ("checking", C)):
        call(f"no permission {step}", "GET", path, who="nobody")
    stranger = Recorder(client, "/api/v1/pharmacy", clinic(engine), names=call.names)
    stranger("foreign payments", "GET", f"{P}?{RANGE}")
    stranger("foreign summary", "GET", f"{S}?{RANGE}")
    stranger("foreign checking", "GET", f"{C}?{RANGE}")
    stranger("foreign supplier", "GET", f"{C}?{RANGE}&supplierId={supplier}")
    stranger("foreign operator", "GET", f"{P}?{RANGE}&operatorId={director}")
    call.raw += stranger.raw
    return call.log


@pytest.fixture(scope="module")
def results(app):  # noqa: F811
    return both(app, run)


def test_reconciliation(results):
    for step in ("payments", "payments by amount", "payments limit", "summary",
                 "summary default window", "checking", "checking matched", "checking overBilled",
                 "checking narrow", "payments clerk", "checking default"):
        assert results[step][0] == 200, (step, results[step])
    assert len(results["payments"][1]["data"]) == 9
    assert results["payments faults"][0] == 400
    totals = results["checking"][1]["data"]["totals"]["byStatus"]
    assert sum(1 for n in totals.values() if n) >= 6, totals


def test_same_responses_as_nestjs(app, results):  # noqa: F811
    assert_same_as_nest(app, run, results)

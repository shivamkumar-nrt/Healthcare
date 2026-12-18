"""GRN register, supplier recovery, audit trail and movement, against NestJS."""

import pytest

from tests.pharmacy_core import app_fixture, compare, results_of
from tests.pharmacy_support import Recorder, _user, clinic, insert, medicine
from tests.test_pharmacy_core2_b import other_headers

BASE = "/api/v1/pharmacy"
REPORTS = ("grn-register", "supplier-recovery", "audit-trail", "movement")


@pytest.fixture(scope="module")
def app():
    return app_fixture()


def run(client, engine):
    c, other = clinic(engine), clinic(engine)
    t, director = c["tenant"], c["users"]["director"]
    supplier = insert(engine, "pharmacy_suppliers", tenantId=t, code="S1", name="Acme")
    second = insert(engine, "pharmacy_suppliers", tenantId=t, code="S2", name="Beta")
    m1 = medicine(engine, t, "Aspirin", "A1", stockQty=30, purchasePrice=2.5,
                  salesUnitLabel="Tablet", purchaseUnitLabel="Strip", unitsPerPurchaseUnit=10)
    m2 = medicine(engine, t, "Bandage", "B1", stockQty=500, purchaseUnitLabel="Box")
    m3 = medicine(engine, t, "Cream", "C1", stockQty=4, purchasePrice=7)
    batch = insert(engine, "pharmacy_medicine_batches", tenantId=t, medicineId=m1, batchNo="B1",
                   expiryDate="2026-01-01", stockQty=30, supplierId=supplier)
    loose = insert(engine, "pharmacy_medicine_batches", tenantId=t, medicineId=m3, batchNo="B2",
                   expiryDate="2026-01-01", stockQty=4)
    for code, who, day, invoice, value, lines in (
            ("G1", supplier, "2026-03-01", "I1", 100.5, (m1, m1)),
            ("G2", second, "2026-03-05", " ", 300, (m1, m2)),
            ("G3", supplier, "2026-03-05", None, 40, ())):
        receipt = insert(engine, "pharmacy_goods_receipts", tenantId=t, code=code,
                         supplierId=who, receiptDate=day, supplierInvoiceNo=invoice,
                         supplierInvoiceDate=day, totalValue=value, lineCount=len(lines),
                         chargedQty=5, freeQty=1)
        for med in lines:
            insert(engine, "pharmacy_goods_receipt_items", tenantId=t, goodsReceiptId=receipt,
                   medicineId=med, medicineName="M", amount=1)
    for code, which, med, qty, cost, status in (
            ("W1", batch, m1, 3, 2.5, "Approved"), ("W2", loose, m3, 2, 7, "Approved"),
            ("W3", batch, m1, 9, 9, "Pending")):
        insert(engine, "pharmacy_write_offs", tenantId=t, code=code, medicineId=med,
               batchId=which, batchNo="B", medicineName="M", quantity=qty, unitCost=cost,
               status=status, requestedByUserId=director, requestedAt="2026-03-02 10:00:00")
    for number, who, total, settled in (("R1", supplier, 30, 10), ("R2", second, 12.5, 0)):
        insert(engine, "pharmacy_purchase_returns", tenantId=t, noteNumber=number,
               financialYear="2025-26", noteDate="2026-03-04", supplierId=who,
               totalAmount=total, settledAmount=settled, createdByUserId=director)
    insert(engine, "user_profiles", userId=director, firstName="Dee", lastName="Rector")
    for n, (actor, kind, old, new) in enumerate((
            (director, "pharmacy_medicine", {"a": "1.00", "b": " x", "c": True, "updatedAt": 1},
             {"a": 1, "b": "x", "c": False, "d": {"e": 1}, "updatedAt": 2}),
            (c["users"]["checker"], "pharmacy_supplier", None, {"name": "n", "z": None}),
            (director, "pharmacy_medicine", {"name": "n"}, None),
            (director, "consultation", None, {"a": 1}))):
        insert(engine, "activity_logs", tenantId=t, actorUserId=actor, actorNamespace="tenant",
               action="update", entityType=kind, entityId=f"e{n}",
               createdAt=f"2026-03-0{n + 1} 12:00:00",
               **{k: v for k, v in (("oldData", old), ("newData", new)) if v is not None})
    for n, (med, kind, qty, when) in enumerate((
            (m1, "Stock Out", 400, "2026-03-10 12:00:00"),
            (m1, "Dispensed", 5, "2026-03-11 12:00:00"),
            (m2, "Dispensed", 1, "2025-12-20 12:00:00"),
            (m3, "Stock In", 9, "2026-03-10 12:00:00"))):
        insert(engine, "pharmacy_stock_transactions", tenantId=t, medicineId=med, code=f"T{n}",
               type=kind, quantity=qty, previousStock=0, newStock=0, createdBy=director,
               transactionDate=when)
    call = Recorder(client, BASE, c, {supplier: "<s1>", second: "<s2>", m1: "<m1>", m2: "<m2>",
                                      m3: "<m3>"})
    stranger = other_headers(other)
    _user(engine, c, "Nobody", "nobody", ("tenant:pharmacy.dispensing:issue",))
    _user(engine, c, "Books", "books", ("tenant:pharmacy.accounting:read",))

    window = "dateFrom=2026-03-01&dateTo=2026-03-31"
    for name in REPORTS:
        call(f"nobody {name}", "GET", f"/reports/{name}", who="nobody")
        call(f"extra {name}", "GET", f"/reports/{name}?zz=1")
    call("grn", "GET", f"/reports/grn-register?{window}")
    call("grn supplier", "GET", f"/reports/grn-register?{window}&supplierId={supplier}")
    call("grn bad", "GET", "/reports/grn-register?dateFrom=no&dateTo=1&supplierId=x")
    call("grn foreign", "GET", f"/reports/grn-register?{window}", who=stranger)
    call("recovery", "GET", f"/reports/supplier-recovery?{window}")
    call("recovery books", "GET", f"/reports/supplier-recovery?{window}", who="books")
    call("recovery bad", "GET", "/reports/supplier-recovery?dateFrom=x")
    call("recovery foreign", "GET", f"/reports/supplier-recovery?{window}", who=stranger)
    call("audit", "GET", f"/reports/audit-trail?{window}")
    call("audit one", "GET", f"/reports/audit-trail?{window}&limit=1")
    call("audit filtered", "GET",
         f"/reports/audit-trail?{window}&entityType=pharmacy_medicine&actorUserId={director}")
    call("audit bad", "GET",
         f"/reports/audit-trail?limit=0&actorUserId=x&entityType={'a' * 65}&dateTo=z")
    call("audit foreign", "GET", f"/reports/audit-trail?{window}", who=stranger)
    call("movement", "GET", "/reports/movement?asOf=2026-03-31")
    call("movement books", "GET", "/reports/movement?asOf=2026-03-31", who="books")
    call("movement year", "GET", "/reports/movement?asOf=2026-03-31&windowDays=365")
    call("movement fast", "GET", "/reports/movement?asOf=2026-03-31&movement=fast")
    call("movement bad", "GET", "/reports/movement?windowDays=0&asOf=q&movement=x")
    call("movement foreign", "GET", "/reports/movement?asOf=2026-03-31", who=stranger)
    return call.log


def test_ops_reports(app):
    ours = results_of(run, app)
    for step in ("grn", "recovery", "audit", "movement"):
        assert ours[step][0] == 200, (step, ours[step])
    compare(run, app, ours)

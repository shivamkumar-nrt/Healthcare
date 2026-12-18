"""Batches, insights, FEFO preview and the picking sheet, compared with NestJS."""

import pytest

from tests.pharmacy_core import Calls, add, app_fixture, clinic, compare, new_id, results_of, sql


@pytest.fixture(scope="module")
def app():
    return app_fixture()


def run(client, engine):
    mine, other = clinic(engine), clinic(engine)
    tenant, branch = mine["tenant"], mine["branch"]
    base = {"tenantId": tenant, "genericName": "G", "manufacturer": "Acme", "category": "Others",
            "mrp": 100, "purchasePrice": 50, "sellingPrice": 90}
    medicine = add(engine, "pharmacy_medicines", code="M1", name="Cream", minStockLevel=50,
                   unitsPerPurchaseUnit=10, **base)
    second = add(engine, "pharmacy_medicines", code="M2", name="Gel", rackLocation="Old rack",
                 schedule="H", **base)
    supplier = add(engine, "pharmacy_suppliers", tenantId=tenant, code="S1", name="Supplier")
    room = add(engine, "pharmacy_storage_locations", tenantId=tenant, branchId=branch,
               nodeType="Room", code="R1", fullCode="R1", name="Room", isRefrigerated=True)
    sql(engine, 'UPDATE pharmacy_medicines SET "storageLocationId" = :r WHERE id = :m',
        r=room, m=medicine)
    receipt = add(engine, "pharmacy_goods_receipts", tenantId=tenant, code="GRN-1",
                  supplierId=supplier, receiptDate="2026-05-01", supplierInvoiceNo="INV1")
    older = add(engine, "pharmacy_goods_receipts", tenantId=tenant, code="GRN-0",
                supplierId=supplier, receiptDate="2026-04-01")
    for grn, rate in ((receipt, 660), (older, 600)):
        add(engine, "pharmacy_goods_receipt_items", tenantId=tenant, goodsReceiptId=grn,
            medicineId=medicine, batchNo="G1", expiryDate="2027-05-05", chargedQty=2, freeQty=1, medicineName="Cream",
            billRate=rate, unitPrice=rate - 10, mrp=1000)
    sale = add(engine, "pharmacy_pos_sales", tenantId=tenant, code="SALE-1", customerType="walkin",
               customerName="Buyer", paymentMethod="Cash", createdBy=new_id())
    add(engine, "pharmacy_pos_sale_items", saleId=sale, medicineId=medicine,
        medicineCode="M1", medicineName="Cream", qty=2, unitPrice=90, discountPercent=5)
    order = add(engine, "pharmacy_purchase_orders", tenantId=tenant, supplierId=supplier,
                code="PO-1", orderDate="2026-05-01", createdBy=new_id(), status="Ordered")
    add(engine, "pharmacy_purchase_order_items", tenantId=tenant, purchaseOrderId=order,
        medicineId=medicine, medicineName="Cream", qty=30, receivedQty=10, unitPrice=5, amount=150)
    call = Calls(client, mine, {medicine: "<medicine>", second: "<second>", supplier: "<supplier>",
                                room: "<room>", receipt: "<grn>", older: "<grn0>"})
    batches = f"/medicines/{medicine}/batches"

    def make(step, path=batches, **body):
        data = call(step, "POST", path, json=body)
        if data and "id" in data:
            call.names[data["id"]] = f"<{step}>"
            return data["id"]
        return new_id()

    call("bad create", "POST", batches, json={"expiryDate": "soon", "openingQty": -1.5,
                                              "mrp": "1", "extra": 1, "supplierId": "x"})
    call("bad create id", "POST", "/medicines/x/batches", json={})
    first = make("first", batchNo=" B1 ", expiryDate="2027-03-31", mfgDate="2026-01-01",
                 openingQty="20", mrp=120, purchasePrice=60, sellingPrice=110,
                 supplierId=supplier, supplierInvoiceNo="INV9", notes="shelf")
    make("duplicate", batchNo="b1", expiryDate="2027-03-31")
    old = make("old", batchNo="B0", expiryDate="2020-01-01", openingQty=5)
    make("empty", batchNo="B2", expiryDate="2029-01-01")
    make("gel", f"/medicines/{second}/batches", batchNo="C1", expiryDate="2027-01-15",
         openingQty=3)
    make("bad supplier", batchNo="B9", expiryDate="2029-01-01", supplierId=new_id())
    make("unknown medicine", f"/medicines/{new_id()}/batches", batchNo="B9",
         expiryDate="2029-01-01")
    add(engine, "pharmacy_write_offs", tenantId=tenant, code="WO1", medicineId=medicine,
        batchId=first, batchNo="B1", quantity=2, reason="Damaged", status="Pending",
        medicineName="Cream", requestedByUserId=new_id())

    one = f"{batches}/{first}"
    call("update", "PUT", one, json={"mrp": 130, "sellingPrice": 115, "notes": None})
    call("same dates", "PUT", one, json={"expiryDate": "2027-03-31", "mfgDate": "2026-01-01"})
    call("change expiry", "PUT", one, json={"expiryDate": "2028-03-31"})
    call("above mrp", "PUT", one, json={"sellingPrice": 500})
    call("revive expired", "PUT", f"{batches}/{old}", json={"status": "Active"})
    call("quarantine", "PUT", f"{batches}/{old}", json={"status": "Quarantined"})
    call("update missing", "PUT", f"{batches}/{new_id()}", json={})
    call("wrong medicine", "PUT", f"/medicines/{second}/batches/{first}", json={})
    call("update bad both", "PUT", "/medicines/x/batches/y", json={"mrp": -1, "status": "Gone"})
    call("update bad ids", "PUT", "/medicines/x/batches/y", json={})

    call("batches", "GET", batches)
    call("batches sellable", "GET", f"{batches}?sellableOnly=false")
    call("batches status", "GET", f"{batches}?status=Quarantined")
    call("batches reader", "GET", batches, who="reader")
    call("batches bad", "GET", f"{batches}?status=x&pharmacyId=y&z=1")
    call("batches bad both", "GET", "/medicines/x/batches?status=x")
    call("batches missing", "GET", f"/medicines/{new_id()}/batches")
    call("batches both places", "GET", f"{batches}?warehouseId={new_id()}&pharmacyId={new_id()}")

    fefo = f"/medicines/{medicine}/fefo-preview"
    call("fefo", "GET", f"{fefo}?qty=25&courseDuration=2%20years")
    call("fefo small", "GET", f"{fefo}?qty=1&courseDuration=abc")
    call("fefo bad", "GET", f"{fefo}?qty=0")
    call("fefo none", "GET", fefo)
    call("fefo bad both", "GET", "/medicines/x/fefo-preview?qty=a")

    for query in ("", "?withStockOnly=false", "?bucket=expired", "?search=b1&limit=1&page=2",
                  "?schedule=h&manufacturer=ACME", "?dumpDays=30&narcotic=false",
                  "?rack=old&conversionMax=5", "?supplierId=" + supplier, "?negativeStock=true"):
        call(f"register {call.clean(query)}", "GET", "/batches" + query)
    call("register reader", "GET", "/batches", who="reader")
    call("register bad", "GET", "/batches?limit=0&bucket=x&medicineId=1&gstPercent=a&q=1")

    call("picking", "GET", "/picking-sheet?withinDays=730")
    call("picking reader", "GET", "/picking-sheet", who="nobody")
    call("picking bad", "GET", "/picking-sheet?withinDays=731")

    insight = f"/medicines/{medicine}/sale-insight"
    call("sale", "GET", insight)
    call("sale patient", "GET", f"{insight}?patientId={new_id()}")
    call("sale reader", "GET", insight, who="reader")
    call("sale bad", "GET", "/medicines/x/sale-insight?patientId=y")
    call("purchase", "GET", f"/medicines/{medicine}/purchase-insight")
    call("purchase reader", "GET", f"/medicines/{medicine}/purchase-insight", who="reader")
    call("purchase empty", "GET", f"/medicines/{second}/purchase-insight")
    call("purchase missing", "GET", f"/medicines/{new_id()}/purchase-insight")

    for step, path in (("foreign batches", batches), ("foreign sale", insight),
                       ("foreign fefo", f"{fefo}?qty=1"), ("foreign register", "/batches"),
                       ("foreign picking", "/picking-sheet")):
        call(step, "GET", path, clinic=other)
    call("foreign update", "PUT", one, clinic=other, json={})
    call("foreign create", "POST", batches, clinic=other,
         json={"batchNo": "Z", "expiryDate": "2029-01-01"})
    call("nobody batches", "GET", batches, who="nobody")

    call.rows(engine, "batch rows", 'SELECT "batchNo", "expiryDate", "stockQty", mrp,'
              ' "purchasePrice", "sellingPrice", status::text, notes, "supplierId"'
              ' FROM pharmacy_medicine_batches WHERE "tenantId" = :t ORDER BY "batchNo"')
    call.rows(engine, "medicine rows", 'SELECT code, "stockQty", mrp, "purchasePrice",'
              ' "sellingPrice", "batchNo", "expiryDate", status::text FROM pharmacy_medicines'
              ' WHERE "tenantId" = :t ORDER BY code')
    call.rows(engine, "ledger", 'SELECT type::text, quantity, "previousStock", "newStock",'
              ' "unitPrice", amount, reason, notes FROM pharmacy_stock_transactions'
              ' WHERE "tenantId" = :t ORDER BY code')
    call.journal(engine)
    return call.log


@pytest.fixture(scope="module")
def ours(app):
    return results_of(run, app)


def test_batches(ours):
    for step in ("first", "update", "batches", "fefo", "register ", "picking", "sale", "purchase"):
        assert ours[step][0] in (200, 201), (step, ours[step])
    assert ours["picking reader"][0] == 403


def test_batches_match_nest(app, ours):
    compare(run, app, ours)

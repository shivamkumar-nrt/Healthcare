"""Purchase orders, receiving and reorder suggestions, against both servers."""

import base64
import re
from datetime import date, timedelta

import pytest

from tests import pharmacy_core as core

ORDERS = "/purchase-orders"
TODAY = date.today()


def seed(engine, clinic):
    tenant = clinic["tenant"]
    supplier = core.add(engine, "pharmacy_suppliers", tenantId=tenant, code="S1", name="Acme",
                        gstin="29ABCDE1234F1Z5", creditDays=30)
    second = core.add(engine, "pharmacy_suppliers", tenantId=tenant, code="S2", name="Zenith",
                      drugLicense="DL1", drugLicenseValidUpto=str(TODAY + timedelta(days=10)))
    inactive = core.add(engine, "pharmacy_suppliers", tenantId=tenant, code="S3", name="Gone",
                        isActive=False)
    medicines = []
    for code, name, supplier_id, pack, price, reorder in (
            ("M1", "Arnica", supplier, 10, 2, 50), ("M2", "Belladonna", second, 1, 40, 5),
            ("M3", "Calendula", None, 1, 7, 4), ("M4", "Drosera", inactive, 1, 3, 9)):
        medicines.append(core.add(
            engine, "pharmacy_medicines", tenantId=tenant, code=code, name=name,
            genericName=name, category="Tablet", manufacturer="X", batchNo="",
            expiryDate="2028-01-31", supplierId=supplier_id, unitsPerPurchaseUnit=pack,
            purchaseUnitLabel="Strip" if pack > 1 else "unit", salesUnitLabel="Tablet",
            purchasePrice=price, mrp=price * 2, sellingPrice=price * 2, gstPercent=12,
            reorderLevel=reorder, minStockLevel=0, maxStockLevel=0, stockQty=0))
    return supplier, second, inactive, medicines


STATE = (
    ("orders", 'SELECT code, status, subtotal, "gstAmount", "totalAmount", "orderDate", notes,'
               ' "receivedDate" IS NOT NULL, "supplierId" FROM pharmacy_purchase_orders'
               ' WHERE "tenantId" = :t ORDER BY code'),
    ("items", 'SELECT "medicineName", qty, "freeQty", "receivedQty", "receivedFreeQty",'
              ' "unitPrice", "gstPercent", amount, "batchId" IS NOT NULL FROM'
              ' pharmacy_purchase_order_items WHERE "tenantId" = :t ORDER BY "medicineName", qty'),
    ("suppliers", 'SELECT code, "totalOrders", "lastOrderDate" FROM pharmacy_suppliers'
                  ' WHERE "tenantId" = :t ORDER BY code'),
    ("medicines", 'SELECT code, "stockQty", mrp, "purchasePrice", "sellingPrice", "batchNo",'
                  ' "expiryDate", status FROM pharmacy_medicines WHERE "tenantId" = :t'
                  ' ORDER BY code'),
    ("batches", 'SELECT "batchNo", "expiryDate", "mfgDate", "stockQty", mrp, "purchasePrice",'
                ' "sellingPrice", "supplierInvoiceNo" FROM pharmacy_medicine_batches'
                ' WHERE "tenantId" = :t ORDER BY "batchNo"'),
    ("codes", 'SELECT code FROM pharmacy_stock_transactions WHERE "tenantId" = :t ORDER BY code'),
    ("ledger", 'SELECT type, quantity, "previousStock", "newStock", "unitPrice", amount,'
               ' "referenceType", "referenceCode", reason, notes, "batchNo" FROM'
               ' pharmacy_stock_transactions WHERE "tenantId" = :t ORDER BY "batchNo", quantity, notes'),
    ("grn", 'SELECT code, "receiptDate", "supplierInvoiceNo", "chargedQty", "freeQty",'
            ' "totalValue", "cashDiscountPercent", "lineCount", notes FROM'
            ' pharmacy_goods_receipts WHERE "tenantId" = :t ORDER BY code'),
    ("grn lines", 'SELECT "medicineName", "batchNo", "expiryDate", "chargedQty", "freeQty",'
                  ' "unitPrice", amount, mrp, "billRate", "discountPercent", "gstPercent",'
                  ' "gstAmount" FROM pharmacy_goods_receipt_items WHERE "tenantId" = :t'
                  ' ORDER BY "medicineName", "batchNo", "chargedQty", "expiryDate"'),
    ("bills", 'SELECT code, "supplierBillNo", "billDate", "dueDate", subtotal, "discountAmount",'
              ' "taxableValue", "cgstAmount", "sgstAmount", "igstAmount", "roundOffAmount",'
              ' "totalAmount", "paidAmount", status, notes, "branchId" IS NOT NULL FROM'
              ' pharmacy_supplier_bills WHERE "tenantId" = :t ORDER BY code'),
    ("vouchers", 'SELECT v."voucherNo", v."voucherType", v."voucherDate", v.narration,'
                 ' v."referenceNo", a.name, l.debit, l.credit, l."againstReference",'
                 ' l."againstDueDate" FROM pharmacy_vouchers v JOIN pharmacy_voucher_lines l'
                 ' ON l."voucherId" = v.id JOIN pharmacy_ledger_accounts a'
                 ' ON a.id = l."ledgerAccountId" WHERE v."tenantId" = :t'
                 ' ORDER BY v."voucherNo", l."lineNo"'),
    ("notices", 'SELECT title, message, type, "entityType", "actionLabel", "actionUrl" FROM'
                ' notifications WHERE "tenantId" = :t ORDER BY title, message'),
)


def by_name(value):
    """NestJS returns an order's lines in no fixed order."""
    if isinstance(value, dict):
        return {k: sorted((by_name(x) for x in v), key=lambda x: x.get("medicineName", ""))
                if k == "items" else by_name(v) for k, v in value.items()}
    return [by_name(v) for v in value] if isinstance(value, list) else value


def export(data):
    """The CSV without its date in the name."""
    if not data or "base64" not in data:
        return data
    return [re.sub(r"\d{4}-\d\d-\d\d\.csv", "<day>.csv", data["fileName"]),
            base64.b64decode(data["base64"]).decode()]


def run(client, engine):
    clinic = core.clinic(engine)
    other = core.clinic(engine)
    call = core.Calls(client, clinic)
    tenant = clinic["tenant"]
    supplier, second, inactive, (arnica, bella, calendula, drosera) = seed(engine, clinic)
    later = str(TODAY + timedelta(days=700))
    soon = str(TODAY + timedelta(days=30))
    past = str(TODAY - timedelta(days=30))

    # reorder
    call("reorder", "GET", "/reorder-suggestions")
    call("reorder grouped", "GET", "/reorder-suggestions?groupBySupplier=false&windowDays=10")
    call("reorder bad", "GET", "/reorder-suggestions?windowDays=0&leadTimeDays=121&coverDays=a&asOf=x&zz=1")
    call("reorder reader", "GET", "/reorder-suggestions", who="reader")
    call("reorder foreign", "GET", "/reorder-suggestions", clinic=other)

    # create
    call("create empty", "POST", ORDERS, json={})
    call("create bad items", "POST", ORDERS, json={
        "supplierId": "x", "orderDate": "no", "items": [{"qty": 0, "unitPrice": -1, "zz": 1}, 5],
        "notes": 4})
    line = {"medicineId": arnica, "qty": 10, "unitPrice": 20, "gstPercent": 12, "freeQty": 2}
    other_line = {"medicineId": bella, "qty": 4, "unitPrice": 0}
    body = {"supplierId": supplier, "orderDate": "2026-05-01", "expectedDelivery": "2026-05-09",
            "items": [line, other_line], "notes": "  first  "}
    call("create inactive supplier", "POST", ORDERS, json={**body, "supplierId": inactive})
    call("create bad medicine", "POST", ORDERS,
         json={**body, "items": [{**line, "medicineId": core.new_id()}]})
    call("create reader", "POST", ORDERS, json=body, who="reader")
    call("create foreign", "POST", ORDERS, json=body, clinic=other)
    first = call("create", "POST", ORDERS, json=body)
    made = call("create second", "POST", ORDERS, json={
        "supplierId": second, "orderDate": "2026-05-03",
        "items": [{"medicineId": calendula, "qty": 3, "unitPrice": 7.5}]})
    call("create no items", "POST", ORDERS,
                 json={"supplierId": second, "orderDate": "2026-05-02", "items": []})

    call("list", "GET", f"{ORDERS}?sortBy=code:ASC")
    call("list filtered", "GET", f"{ORDERS}?filter.status=$in:Draft,Ordered&filter.supplierId={supplier}&limit=1")
    call("list search", "GET", f"{ORDERS}?search=first&sortBy=totalAmount:DESC")
    call("list dates", "GET", f"{ORDERS}?filter.orderDate=$gte:2026-05-02&sortBy=orderDate:ASC")
    call("list foreign", "GET", ORDERS, clinic=other)
    call("list reader", "GET", ORDERS, who="reader")
    exported = call("export", "GET", f"{ORDERS}/export?sortBy=code:ASC")
    call.log[-1] = ("export", call.log[-1][1], export(exported))
    call("get", "GET", f"{ORDERS}/{first['id']}")
    call("get bad", "GET", f"{ORDERS}/x")
    call("get missing", "GET", f"{ORDERS}/{core.new_id()}")
    call("get foreign", "GET", f"{ORDERS}/{first['id']}", clinic=other)

    # update and status
    call("put bad both", "PUT", f"{ORDERS}/x", json={})
    call("put bad id", "PUT", f"{ORDERS}/x", json=body)
    call("put missing", "PUT", f"{ORDERS}/{core.new_id()}", json=body)
    call("put foreign", "PUT", f"{ORDERS}/{first['id']}", json=body, clinic=other)
    call("put", "PUT", f"{ORDERS}/{first['id']}", json={
        **body, "supplierId": second, "notes": "changed",
        "items": [{k: v for k, v in line.items() if k != "freeQty"}, other_line]})
    call("status bad both", "PATCH", f"{ORDERS}/x/status", json={"status": "No", "z": 1})
    call("status missing", "PATCH", f"{ORDERS}/{core.new_id()}/status", json={"status": "Ordered"})
    call("status foreign", "PATCH", f"{ORDERS}/{first['id']}/status", json={"status": "Ordered"},
         clinic=other)
    call("status ordered", "PATCH", f"{ORDERS}/{first['id']}/status", json={"status": "Ordered"})
    call("status same", "PATCH", f"{ORDERS}/{first['id']}/status", json={"status": "Ordered"})
    call("status cancel", "PATCH", f"{ORDERS}/{made['id']}/status", json={"status": "Cancelled"})
    call("put cancelled", "PUT", f"{ORDERS}/{made['id']}", json=body)
    empty = call("create third", "POST", ORDERS, json={
        "supplierId": second, "orderDate": "2026-05-02",
        "items": [{"medicineId": calendula, "qty": 1, "unitPrice": 1}]})
    call("status received", "PATCH", f"{ORDERS}/{empty['id']}/status", json={"status": "Received"})
    call("status rollback", "PATCH", f"{ORDERS}/{empty['id']}/status", json={"status": "Draft"})

    # receive
    items = {i["medicineName"]: i["id"] for i in
             call("get before receive", "GET", f"{ORDERS}/{first['id']}")["items"]}
    receive = f"{ORDERS}/{first['id']}/receive"
    good = {"itemId": items["Arnica"], "receivedQty": 6, "freeQty": 1, "batchNo": " A-1 ",
            "expiryDate": later, "mrp": 5, "unitPrice": 25}
    call("receive bad both", "POST", f"{ORDERS}/x/receive", json={})
    call("receive bad line", "POST", receive, json={"items": [
        {"itemId": "x", "receivedQty": 0, "unitPrice": 0, "mrp": -1, "freeQty": 1.5}],
        "warehouseId": "x"})
    call("receive text rate", "POST", receive, json={"items": [{**good, "unitPrice": "5"}]})
    call("receive missing", "POST", f"{ORDERS}/{core.new_id()}/receive", json={"items": [good]})
    call("receive foreign", "POST", receive, json={"items": [good]}, clinic=other)
    call("receive cancelled", "POST", f"{ORDERS}/{made['id']}/receive", json={"items": [good]})
    call("receive full", "POST", f"{ORDERS}/{empty['id']}/receive", json={"items": [good]})
    call("receive nothing", "POST", receive, json={"items": []})
    call("receive blocked", "POST", receive,
         json={"items": [{**good, "expiryDate": past, "mrp": 1}]})
    call("receive too many", "POST", receive, json={"items": [{**good, "receivedQty": 99}]})
    call("receive no expiry", "POST", receive,
         json={"items": [{k: v for k, v in good.items() if k != "expiryDate"}]})
    call("receive no batch", "POST", receive,
         json={"items": [{"itemId": items["Arnica"], "receivedQty": 1}]})
    call("receive zero rate", "POST", receive,
         json={"items": [{"itemId": items["Belladonna"], "receivedQty": 1, "batchNo": "B-1",
                          "expiryDate": later}]})
    call("receive part", "POST", receive,
         json={"items": [{**good, "expiryDate": soon}], "supplierInvoiceNo": "INV-1",
               "supplierInvoiceDate": "2026-05-04", "receivedDate": "2026-05-05",
               "notes": " two boxes "})
    call("receive rest", "POST", receive, json={"items": [
        {"itemId": items["Arnica"], "receivedQty": 4},
        {"itemId": items["Belladonna"], "receivedQty": 4, "unitPrice": 41.5, "batchNo": "B-1",
         "expiryDate": later, "mfgDate": past}]})
    call("receive again", "POST", receive, json={"items": [good]})

    # direct receipt
    direct = "/receipts/direct"
    row = {"medicineId": calendula, "batchNo": "C-1", "expiryDate": later, "qty": 5,
           "freeQty": 1, "unitPrice": 7, "mrp": 15, "amount": 35.01, "billRate": 8,
           "discountPercent": 3, "schemePercent": 10, "sellingPrice": 14}
    call("direct empty", "POST", direct, json={"items": []})
    call("direct bad", "POST", direct, json={
        "supplierId": "x", "cashDiscountPercent": 101, "items": [
            {"qty": -1, "unitPrice": 0, "schemePercent": 101}, "x"]})
    call("direct reader", "POST", direct, json={"items": [row]}, who="reader")
    call("direct foreign", "POST", direct, json={"items": [row]}, clinic=other)
    call("direct supplier", "POST", direct, json={"supplierId": inactive, "items": [row]})
    call("direct missing", "POST", direct, json={"items": [{**row, "medicineId": core.new_id()}]})
    call("direct no qty", "POST", direct, json={"items": [{**row, "qty": 0, "freeQty": 0}]})
    call("direct amount", "POST", direct, json={"items": [{**row, "amount": 40}]})
    call("direct", "POST", direct, json={
        "supplierId": second, "supplierInvoiceNo": "Z-9", "cashDiscountPercent": 10,
        "items": [row, {**row, "medicineId": drosera, "batchNo": "D-1", "qty": 0, "freeQty": 4,
                        "amount": None}]})
    call("direct same batch", "POST", direct, json={
        "supplierId": second, "supplierInvoiceNo": "Z-9", "receivedDate": "2026-06-01",
        "items": [{**row, "mrp": 16, "expiryDate": soon}], "notes": "again"})
    call("direct no supplier", "POST", direct, json={"items": [{**row, "batchNo": "C-2"}]})

    # drafting from suggestions
    call("draft bad", "POST", f"{ORDERS}/from-suggestions", json={
        "medicineIds": ["x"], "orderDate": "no", "windowDays": 0, "leadTimeDays": 181,
        "coverDays": 0, "notes": 1})
    call("draft reader", "POST", f"{ORDERS}/from-suggestions", json={}, who="reader")
    call("draft foreign", "POST", f"{ORDERS}/from-suggestions", json={}, clinic=other)
    core.sql(engine, 'UPDATE pharmacy_medicines SET "reorderLevel" = 500 WHERE "tenantId" = :t',
             t=tenant)
    call("reorder after", "GET", "/reorder-suggestions?groupBySupplier=true")
    call("draft", "POST", f"{ORDERS}/from-suggestions", json={"orderDate": "2026-07-01"})
    call("draft again", "POST", f"{ORDERS}/from-suggestions",
         json={"medicineIds": [arnica], "windowDays": "7", "notes": "n"})

    for step, statement in STATE:
        call.rows(engine, step, statement)
    call.rows(engine, "journal", 'SELECT action::text, "entityType", "oldData"::text, "newData"::text'
                                 ' FROM activity_logs WHERE "tenantId" = :t'
                                 ' ORDER BY "createdAt", "entityType", action::text,'
                                 ' "newData"::text, "oldData"::text')
    return [(step, status, by_name(body)) for step, status, body in call.log]


@pytest.fixture(scope="module")
def app():
    return core.app_fixture()


@pytest.fixture(scope="module")
def ours(app):
    return core.results_of(run, app)


def test_statuses(ours):
    for step in ("reorder", "create", "list", "export", "get", "put", "status ordered",
                 "receive part", "receive rest", "direct", "draft"):
        assert ours[step][0] in (200, 201), (step, ours[step])


def test_same_as_nest(app, ours):
    core.compare(run, app, ours)

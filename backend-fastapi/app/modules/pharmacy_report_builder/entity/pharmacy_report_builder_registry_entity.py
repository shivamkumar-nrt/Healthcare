"""pharmacy.report-builder.registry.ts: the only place report SQL comes from."""

import re

FILTER_OPS = ("eq", "neq", "gt", "gte", "lt", "lte", "between", "in", "notIn", "contains",
              "startsWith", "isNull", "notNull")
AGGREGATE_FNS = ("count", "countDistinct", "sum", "avg", "min", "max")

BUILDER = "tenant:nav.pharmacy.reports:read"
COSTS = "tenant:pharmacy.costs:read"
ACCOUNTING = "tenant:pharmacy.accounting:read"
SALES_READERS = ("tenant:nav.pharmacy.sales-records:read", "tenant:pharmacy.inventory:stock",
                 ACCOUNTING)
TENDER_READERS = ("tenant:pharmacy.billing:payment", "tenant:nav.pharmacy.sales-records:read",
                  ACCOUNTING)
PURCHASE_READERS = ("tenant:pharmacy.inventory:purchase", ACCOUNTING)
STOCK_READERS = ("tenant:pharmacy.inventory:stock", "tenant:pharmacy.inventory:expiry",
                 ACCOUNTING)

STRING_OPS = ("eq", "neq", "in", "notIn", "contains", "startsWith", "isNull", "notNull")
NUMBER_OPS = ("eq", "neq", "gt", "gte", "lt", "lte", "between", "isNull", "notNull")
DATE_OPS = ("eq", "gte", "lte", "between", "isNull", "notNull")
ENUM_OPS = ("eq", "neq", "in", "notIn")

_PATH = re.compile(r"\b(item|sale|medicine|batch|branch|payment|gri|grn|supplier|bill|po|balance"
                   r"|pharmacy|warehouse|tx)\.([A-Za-z]+)\b")


def sql(expression: str) -> str:
    """`alias.property` as TypeORM rewrites it: the quoted alias and column."""
    return _PATH.sub(lambda m: f'"{m[1]}"."{m[2]}"', expression)


def _field(label, expr, kind, groupable, aggregates, ops, values=None, sensitivity=None):
    return {"label": label, "expr": sql(expr), "type": kind, "enumValues": values,
            "groupable": groupable, "aggregates": aggregates, "filterOps": ops,
            "sensitivity": sensitivity}


def string(label, expr, groupable=True):
    return _field(label, expr, "string", groupable, ("countDistinct",), STRING_OPS)


def number(label, expr, sensitivity=None, groupable=False):
    return _field(label, expr, "number", groupable, ("sum", "avg", "min", "max"), NUMBER_OPS,
                  sensitivity=sensitivity)


def cost(label, expr):
    return number(label, expr, "cost")


def date(label, expr):
    return _field(label, expr, "date", True, ("min", "max", "countDistinct"), DATE_OPS)


def enum(label, expr, values):
    return _field(label, expr, "enum", True, ("countDistinct",), ENUM_OPS, values)


def month(label, date_expr):
    return _field(label, f"TO_CHAR({date_expr}, 'YYYY-MM')", "string", True, ("countDistinct",),
                  ("eq", "in"))


SALE_KINDS = ("Sale", "Adjustment")
METHODS = ("Cash", "Card", "UPI", "Online")
CUSTOMER_TYPES = ("walkin", "patient")
PAYMENT_STATUSES = ("Paid", "Partial", "Pending")
TENDER_ENTRY_TYPES = ("Sale", "Collection", "Refund")
BATCH_STATUSES = ("Active", "Quarantined", "WrittenOff")
LOCATION_TYPES = ("warehouse", "pharmacy", "department")
TRANSACTION_TYPES = ("Stock In", "Stock Out", "Adjustment", "Dispensed", "Returned",
                     "Expired Removal", "Write Off", "Vial Opened", "Vial Discarded")
REFERENCE_TYPES = ("Purchase Order", "Prescription", "Manual", "Audit", "Return", "POS Sale",
                   "POS Return", "Indent", "Procedure", "Department Return", "Write Off",
                   "Credit Note", "Purchase Return", "Stock Take", "Open Vial")
BILL_STATUSES = ("Unpaid", "Partially Paid", "Paid", "Cancelled")
ORDER_STATUSES = ("Draft", "Ordered", "Partially Received", "Received", "Cancelled")

SALE_DATE = "COALESCE(sale.invoiceDate, CAST(sale.createdAt AS date))"
TENDER_DATE = "COALESCE(payment.collectedOn, sale.invoiceDate, CAST(sale.createdAt AS date))"
LINE_UNIT_COST = "COALESCE(batch.purchasePrice, medicine.purchasePrice)"
STOCK_BRANCH = "COALESCE(pharmacy.branchId, balance.warehouseBranchId)"
MOVEMENT_BRANCH = "COALESCE(pharmacy.branchId, tx.warehouseBranchId)"

MEDICINE_FIELDS = {
    "category": string("Category", "medicine.category"),
    "manufacturer": string("Manufacturer", "medicine.manufacturer"),
    "generic_name": string("Generic name", "medicine.genericName"),
    "schedule": string("Schedule", "medicine.schedule"),
}


def join(kind: str, table: str, alias: str, on: str) -> dict:
    """A relation join; a soft-deleted row never joins, as in TypeORM."""
    return {"kind": kind, "table": table, "alias": alias,
            "on": sql(f'{on} AND {alias}.deletedAt IS NULL')}


def dataset(key, label, description, root, joins, tenant, fixed, branch, date_field, readers,
            fields, default_filter=None):
    return {"key": key, "label": label, "description": description, "root": root,
            "joins": joins, "tenantPredicate": sql(tenant),
            "fixedPredicates": [sql(p) for p in fixed], "defaultFilter": default_filter,
            "branchPredicate": sql(branch) if branch else None,
            "dateField": ({"label": date_field[0], "expr": sql(date_field[1])}
                          if date_field else None),
            "requiredPermissionsAny": readers, "fields": fields}


_BRANCH_JOIN = join("left", "branches", "branch", "branch.id = sale.branchId")

SALES_LINES = dataset(
    "sales_lines", "Sales - bill lines",
    "One row per medicine line on a counter bill. Bill edits (adjustments) are excluded unless"
    " you filter on bill kind.",
    ("pharmacy_pos_sale_items", "item"),
    [join("inner", "pharmacy_pos_sales", "sale", "sale.id = item.saleId"),
     join("left", "pharmacy_medicines", "medicine", "medicine.id = item.medicineId"),
     join("left", "pharmacy_medicine_batches", "batch", "batch.id = item.batchId"), _BRANCH_JOIN],
    "sale.tenantId = :tenantId", ["sale.deletedAt IS NULL", "item.deletedAt IS NULL"],
    "sale.branchId IN :branchIds", ("Bill date", SALE_DATE), SALES_READERS, {
        "bill_date": date("Bill date", SALE_DATE),
        "bill_month": month("Bill month", SALE_DATE),
        "bill_no": string("Invoice no.", "sale.invoiceNumber"),
        "sale_code": string("Sale code", "sale.code"),
        "bill_kind": enum("Bill kind", "sale.kind", SALE_KINDS),
        "branch_name": string("Branch", "branch.name"),
        "payment_method": enum("Payment method", "sale.paymentMethod", METHODS),
        "customer_type": enum("Customer type", "sale.customerType", CUSTOMER_TYPES),
        "doctor_name": string("Prescriber", "sale.doctorName"),
        "medicine_name": string("Medicine", "item.medicineName"),
        "medicine_code": string("Medicine code", "item.medicineCode"),
        **MEDICINE_FIELDS,
        "hsn_code": string("HSN", "item.hsnCode"),
        "batch_no": string("Batch", "item.batchNo"),
        "expiry_date": date("Expiry", "item.expiryDate"),
        "qty": number("Quantity", "item.qty"),
        "unit_price": number("Unit price", "item.unitPrice"),
        "gst_percent": number("GST %", "item.gstPercent", groupable=True),
        "gross_amount": number("Gross", "item.subtotal"),
        "discount_amount": number("Discount", "item.discountAmount"),
        "taxable_value": number("Taxable value", "item.taxableValue"),
        "cgst_amount": number("CGST", "item.cgstAmount"),
        "sgst_amount": number("SGST", "item.sgstAmount"),
        "igst_amount": number("IGST", "item.igstAmount"),
        "gst_amount": number("GST", "item.gstAmount"),
        "total_amount": number("Line total", "item.totalAmount"),
        "unit_cost": cost("Unit cost", LINE_UNIT_COST),
        "cost_amount": cost("Cost of goods", f"item.qty * {LINE_UNIT_COST}"),
        "margin_amount": cost("Margin", f"item.taxableValue - item.qty * {LINE_UNIT_COST}"),
    }, {"field": "bill_kind", "op": "eq", "value": "Sale"})

SALES_BILLS = dataset(
    "sales_bills", "Sales - bills",
    "One row per counter bill. Bill edits (adjustments) are excluded unless you filter on bill"
    " kind.",
    ("pharmacy_pos_sales", "sale"), [join("left", "branches", "branch", "branch.id = sale.branchId")],
    "sale.tenantId = :tenantId", ["sale.deletedAt IS NULL"], "sale.branchId IN :branchIds",
    ("Bill date", SALE_DATE), SALES_READERS, {
        "bill_date": date("Bill date", SALE_DATE),
        "bill_month": month("Bill month", SALE_DATE),
        "bill_no": string("Invoice no.", "sale.invoiceNumber"),
        "sale_code": string("Sale code", "sale.code"),
        "bill_kind": enum("Bill kind", "sale.kind", SALE_KINDS),
        "branch_name": string("Branch", "branch.name"),
        "payment_method": enum("Payment method", "sale.paymentMethod", METHODS),
        "payment_status": enum("Payment status", "sale.paymentStatus", PAYMENT_STATUSES),
        "customer_type": enum("Customer type", "sale.customerType", CUSTOMER_TYPES),
        "doctor_name": string("Prescriber", "sale.doctorName"),
        "item_count": number("Lines", "sale.itemCount"),
        "subtotal": number("Subtotal", "sale.subtotal"),
        "discount_amount": number("Discount", "sale.discountAmount"),
        "taxable_value": number("Taxable value", "sale.taxableValue"),
        "cgst_amount": number("CGST", "sale.cgstAmount"),
        "sgst_amount": number("SGST", "sale.sgstAmount"),
        "igst_amount": number("IGST", "sale.igstAmount"),
        "gst_amount": number("GST", "sale.gstAmount"),
        "delivery_charge": number("Delivery charge", "sale.deliveryCharge"),
        "round_off": number("Round-off", "sale.roundOffAmount"),
        "total_amount": number("Bill total", "sale.totalAmount"),
        "paid_amount": number("Paid", "sale.paidAmount"),
        "due_amount": number("Due", "sale.dueAmount"),
    }, {"field": "bill_kind", "op": "eq", "value": "Sale"})

TENDERS = dataset(
    "tenders", "Payments received (tenders)",
    "One row per tender - cash, card or UPI taken at the counter, later collections and refunds"
    " - dated by the day the money moved.",
    ("pharmacy_pos_sale_payments", "payment"),
    [join("inner", "pharmacy_pos_sales", "sale", "sale.id = payment.saleId"), _BRANCH_JOIN],
    "payment.tenantId = :tenantId AND sale.tenantId = :tenantId",
    ["payment.deletedAt IS NULL", "sale.deletedAt IS NULL"], "sale.branchId IN :branchIds",
    ("Collected on", TENDER_DATE), TENDER_READERS, {
        "collected_on": date("Collected on", TENDER_DATE),
        "collected_month": month("Collected month", TENDER_DATE),
        "method": string("Method", "payment.method"),
        "entry_type": enum("Entry type", "payment.entryType", TENDER_ENTRY_TYPES),
        "bill_no": string("Invoice no.", "sale.invoiceNumber"),
        "branch_name": string("Branch", "branch.name"),
        "amount": number("Amount", "payment.amount"),
    })

PURCHASE_LINES = dataset(
    "purchase_lines", "Purchases - goods receipt lines",
    "One row per item received on a goods receipt (GRN). Purchasing is clinic-wide, so this is"
    " not branch-filtered.",
    ("pharmacy_goods_receipt_items", "gri"),
    [join("inner", "pharmacy_goods_receipts", "grn", "grn.id = gri.goodsReceiptId"),
     join("left", "pharmacy_suppliers", "supplier", "supplier.id = grn.supplierId"),
     join("left", "pharmacy_medicines", "medicine", "medicine.id = gri.medicineId")],
    "gri.tenantId = :tenantId AND grn.tenantId = :tenantId",
    ["gri.deletedAt IS NULL", "grn.deletedAt IS NULL"], None,
    ("Receipt date", "grn.receiptDate"), PURCHASE_READERS, {
        "receipt_date": date("Receipt date", "grn.receiptDate"),
        "receipt_month": month("Receipt month", "grn.receiptDate"),
        "grn_code": string("GRN", "grn.code"),
        "supplier_name": string("Supplier", "supplier.name"),
        "supplier_invoice_no": string("Supplier invoice", "grn.supplierInvoiceNo"),
        "medicine_name": string("Medicine", "gri.medicineName"),
        **MEDICINE_FIELDS,
        "batch_no": string("Batch", "gri.batchNo"),
        "expiry_date": date("Expiry", "gri.expiryDate"),
        "charged_qty": number("Charged qty", "gri.chargedQty"),
        "free_qty": number("Free qty", "gri.freeQty"),
        "mrp": number("MRP", "gri.mrp"),
        "unit_price": cost("Purchase rate", "gri.unitPrice"),
        "amount": cost("Purchase amount", "gri.amount"),
    })

SUPPLIER_BILLS = dataset(
    "supplier_bills", "Supplier bills",
    "One row per supplier bill entered in payables. Clinic-wide; not branch-filtered.",
    ("pharmacy_supplier_bills", "bill"),
    [join("left", "pharmacy_suppliers", "supplier", "supplier.id = bill.supplierId")],
    "bill.tenantId = :tenantId", ["bill.deletedAt IS NULL"], None,
    ("Bill date", "bill.billDate"), PURCHASE_READERS, {
        "bill_date": date("Bill date", "bill.billDate"),
        "bill_month": month("Bill month", "bill.billDate"),
        "due_date": date("Due date", "bill.dueDate"),
        "code": string("Code", "bill.code"),
        "supplier_bill_no": string("Supplier bill no.", "bill.supplierBillNo"),
        "supplier_name": string("Supplier", "supplier.name"),
        "status": enum("Status", "bill.status", BILL_STATUSES),
        "subtotal": number("Subtotal", "bill.subtotal"),
        "discount_amount": number("Discount", "bill.discountAmount"),
        "taxable_value": number("Taxable value", "bill.taxableValue"),
        "cgst_amount": number("CGST", "bill.cgstAmount"),
        "sgst_amount": number("SGST", "bill.sgstAmount"),
        "igst_amount": number("IGST", "bill.igstAmount"),
        "freight_amount": number("Freight", "bill.freightAmount"),
        "other_charges": number("Other charges", "bill.otherCharges"),
        "total_amount": number("Bill total", "bill.totalAmount"),
        "paid_amount": number("Paid", "bill.paidAmount"),
        "outstanding_amount": number("Outstanding", "bill.totalAmount - bill.paidAmount"),
    })

PURCHASE_ORDERS = dataset(
    "purchase_orders", "Purchase orders",
    "One row per purchase order. Clinic-wide; not branch-filtered.",
    ("pharmacy_purchase_orders", "po"),
    [join("left", "pharmacy_suppliers", "supplier", "supplier.id = po.supplierId")],
    "po.tenantId = :tenantId", ["po.deletedAt IS NULL"], None,
    ("Order date", "po.orderDate"), PURCHASE_READERS, {
        "order_date": date("Order date", "po.orderDate"),
        "order_month": month("Order month", "po.orderDate"),
        "expected_delivery": date("Expected delivery", "po.expectedDelivery"),
        "received_date": date("Received on", "po.receivedDate"),
        "code": string("PO no.", "po.code"),
        "supplier_name": string("Supplier", "supplier.name"),
        "status": enum("Status", "po.status", ORDER_STATUSES),
        "subtotal": number("Subtotal", "po.subtotal"),
        "gst_amount": number("GST", "po.gstAmount"),
        "total_amount": number("Total", "po.totalAmount"),
    })

STOCK = dataset(
    "stock", "Stock on hand",
    "Current stock by batch and location - a snapshot as of now, so the date range is not"
    " applied.",
    ("pharmacy_stock_balances", "balance"),
    [join("inner", "pharmacy_medicines", "medicine", "medicine.id = balance.medicineId"),
     join("inner", "pharmacy_medicine_batches", "batch", "batch.id = balance.batchId"),
     join("left", "pharmacy_locations", "pharmacy", "pharmacy.id = balance.pharmacyId"),
     join("left", "pharmacy_warehouses", "warehouse", "warehouse.id = balance.warehouseId")],
    "balance.tenantId = :tenantId AND medicine.tenantId = :tenantId",
    ["balance.deletedAt IS NULL", "medicine.deletedAt IS NULL"], f"{STOCK_BRANCH} IN :branchIds",
    None, STOCK_READERS, {
        "location_type": enum("Location type", "balance.locationType", LOCATION_TYPES),
        "pharmacy_name": string("Pharmacy counter", "pharmacy.name"),
        "warehouse_name": string("Warehouse", "warehouse.name"),
        "medicine_name": string("Medicine", "medicine.name"),
        "medicine_code": string("Medicine code", "medicine.code"),
        **MEDICINE_FIELDS,
        "batch_no": string("Batch", "batch.batchNo"),
        "expiry_date": date("Expiry", "batch.expiryDate"),
        "batch_status": enum("Batch status", "batch.status", BATCH_STATUSES),
        "stock_qty": number("Stock qty", "balance.stockQty"),
        "reorder_level": number("Reorder level", "balance.reorderLevel"),
        "mrp": number("MRP", "batch.mrp"),
        "selling_price": number("Selling price", "batch.sellingPrice"),
        "mrp_value": number("Value at MRP", "balance.stockQty * batch.mrp"),
        "purchase_price": cost("Purchase price", "batch.purchasePrice"),
        "stock_value": cost("Value at cost", "balance.stockQty * batch.purchasePrice"),
    })

STOCK_MOVEMENTS = dataset(
    "stock_movements", "Stock movements",
    "One row per stock ledger entry: receipts, sales, returns, adjustments, write-offs and"
    " transfers.",
    ("pharmacy_stock_transactions", "tx"),
    [join("inner", "pharmacy_medicines", "medicine", "medicine.id = tx.medicineId"),
     join("left", "pharmacy_locations", "pharmacy", "pharmacy.id = tx.pharmacyId")],
    "tx.tenantId = :tenantId AND medicine.tenantId = :tenantId", ["tx.deletedAt IS NULL"],
    f"{MOVEMENT_BRANCH} IN :branchIds",
    ("Movement date", "CAST(tx.transactionDate AS date)"), STOCK_READERS, {
        "movement_date": date("Movement date", "CAST(tx.transactionDate AS date)"),
        "movement_month": month("Movement month", "tx.transactionDate"),
        "code": string("Entry code", "tx.code"),
        "movement_type": enum("Type", "tx.type", TRANSACTION_TYPES),
        "reference_type": enum("Reference type", "tx.referenceType", REFERENCE_TYPES),
        "reference_code": string("Reference", "tx.referenceCode"),
        "pharmacy_name": string("Pharmacy counter", "pharmacy.name"),
        "medicine_name": string("Medicine", "medicine.name"),
        **MEDICINE_FIELDS,
        "batch_no": string("Batch", "tx.batchNo"),
        "quantity": number("Quantity", "tx.quantity"),
        "unit_price": cost("Unit rate", "tx.unitPrice"),
        "amount": cost("Value", "tx.amount"),
    })

DATASETS = {d["key"]: d for d in (SALES_LINES, SALES_BILLS, TENDERS, PURCHASE_LINES,
                                  SUPPLIER_BILLS, PURCHASE_ORDERS, STOCK, STOCK_MOVEMENTS)}


def find_dataset(key):
    return DATASETS.get(key) if isinstance(key, str) else None


def find_field(dataset_: dict, key):
    return dataset_["fields"].get(key) if isinstance(key, str) else None


def permission_keys() -> list:
    """Every permission any dataset or the builder itself may ask about."""
    keys = dict.fromkeys((BUILDER, COSTS, ACCOUNTING))
    for found in DATASETS.values():
        keys.update(dict.fromkeys(found["requiredPermissionsAny"]))
    return list(keys)

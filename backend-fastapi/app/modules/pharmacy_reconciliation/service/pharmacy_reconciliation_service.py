"""TenantPharmacyReconciliationService: the payments register and the purchase three-way match."""

from datetime import datetime, timezone

from sqlalchemy.engine import Connection

from app.core.pharmacy_core2 import user_names
from app.core.pharmacy_values import plain
from app.modules.pharmacy_reconciliation.repository import pharmacy_reconciliation_repository as repo
from app.modules.pharmacy_reconciliation.service import pharmacy_reconciliation_matching_service as matching
from app.modules.pharmacy_reconciliation.service import pharmacy_reconciliation_payments_service as payments
from app.modules.pharmacy_reconciliation.entity.pharmacy_reconciliation_entity import (
    DEFAULT_WINDOW_DAYS,
    DOCUMENT_CAP,
    METHODS,
    SUMMARY_ROW_CAP,
)


def resolve_period(query: dict) -> dict:
    """The window asked for; 30 days to today (UTC) when no dates are given."""
    to = (query.get("dateTo") or "").strip() or datetime.now(timezone.utc).strftime("%Y-%m-%d")
    start = (query.get("dateFrom") or "").strip() or payments.shift_iso_date(
        to, -DEFAULT_WINDOW_DAYS)
    return {"from": start, "to": to}


def _refund_rows(conn: Connection, query: dict, period: dict, tenant: str) -> list:
    """Refunds paid on returns, as register rows with negative amounts."""
    if query.get("entryType") and query["entryType"] != payments.RETURN_REFUND:
        return []
    methods = [query["method"]] if query.get("method") else list(METHODS)
    rows = repo.refund_rows(conn, query, period, tenant, methods)
    known = {m.lower(): m for m in METHODS}
    return [{**row, "method": known.get(str(row["method"]).lower(), row["method"]),
             "entryType": payments.RETURN_REFUND, "saleKind": "Sale", "saleCreatedBy": None}
            for row in rows]


def _with_names(conn: Connection, raw: list) -> list:
    names = user_names(conn, [i for row in raw for i in (row["paymentCreatedBy"],
                                                         row["saleCreatedBy"])])
    return [payments.register_row(row, names) for row in raw]


def list_payments(conn: Connection, tenant: str, query: dict) -> list:
    period = resolve_period(query)
    descending = query.get("sortOrder") != "ASC"
    direction = "DESC" if descending else "ASC"
    first = 'p.amount' if query.get("sortBy") == "amount" \
        else 'COALESCE(p."collectedOn", s."invoiceDate")'
    limit = query.get("limit") if query.get("limit") is not None else 100
    raw = repo.payment_rows(
        conn, query, period, tenant,
        f'{first} {direction}, p."createdAt" {direction}, p.id {direction}', int(limit))
    merged = raw + _refund_rows(conn, query, period, tenant)

    def day(row):
        return payments.iso_date_only(row["collectedOn"]) \
            or payments.iso_date_only(row["invoiceDate"]) or ""

    if query.get("sortBy") == "amount":
        merged.sort(key=lambda r: float(r["amount"] if r["amount"] is not None else 0),
                    reverse=descending)
    else:
        merged.sort(key=day, reverse=descending)
    return _with_names(conn, merged[:limit])


def summarise_payments(conn: Connection, tenant: str, query: dict) -> dict:
    period = resolve_period(query)
    raw = repo.payment_rows(
        conn, query, period, tenant,
        'COALESCE(p."collectedOn", s."invoiceDate") DESC, p."createdAt" DESC',
        SUMMARY_ROW_CAP + 1)
    raw += _refund_rows(conn, query, period, tenant)
    truncated = len(raw) > SUMMARY_ROW_CAP
    rows = _with_names(conn, raw[:SUMMARY_ROW_CAP] if truncated else raw)
    return {"period": period, "truncated": truncated, **payments.summarise(rows, METHODS)}


def _ids(values) -> list:
    return list(dict.fromkeys(str(v) for v in values if v))


def _grn(row: dict) -> dict:
    return {"id": str(row["id"]), "code": row["code"],
            "purchaseOrderId": str(row["purchaseOrderId"]) if row["purchaseOrderId"] else None,
            "supplierId": str(row["supplierId"]), "receiptDate": str(row["receiptDate"])[:10],
            "supplierInvoiceNo": row["supplierInvoiceNo"], "totalValue": row["totalValue"],
            "items": [{"medicineId": str(i["medicineId"]), "medicineName": i["medicineName"],
                       "purchaseUnitLabel": i["purchaseUnitLabel"],
                       "salesUnitLabel": i["salesUnitLabel"],
                       "unitsPerPurchaseUnit": i["unitsPerPurchaseUnit"],
                       "chargedQty": i["chargedQty"], "freeQty": i["freeQty"],
                       "unitPrice": i["unitPrice"], "amount": i["amount"]}
                      for i in row["items"]]}


def _bill(row: dict) -> dict:
    keys = ("code", "supplierBillNo", "taxableValue", "cgstAmount", "sgstAmount", "igstAmount",
            "cessAmount", "totalAmount")
    return {"id": str(row["id"]), "supplierId": str(row["supplierId"]),
            "billDate": str(row["billDate"])[:10],
            "purchaseOrderId": str(row["purchaseOrderId"]) if row["purchaseOrderId"] else None,
            **{k: row[k] for k in keys}}


def _po(row: dict) -> dict:
    return {"id": str(row["id"]), "code": row["code"], "supplierId": str(row["supplierId"]),
            "status": row["status"],
            "items": [{"medicineId": str(i["medicineId"]), "medicineName": i["medicineName"],
                       "purchaseUnitLabel": i["purchaseUnitLabel"],
                       "salesUnitLabel": i["salesUnitLabel"],
                       "unitsPerPurchaseUnit": i["unitsPerPurchaseUnit"], "qty": i["qty"],
                       "receivedQty": i["receivedQty"], "unitPrice": i["unitPrice"],
                       "gstPercent": i["gstPercent"]} for i in row["items"]]}


def purchase_checking(conn: Connection, tenant: str, query: dict) -> dict:
    """Orders, receipts and bills in the period, matched."""
    period = resolve_period(query)
    supplier = query.get("supplierId")
    extra, base = (" AND {a}.\"supplierId\" = CAST(:supplier AS uuid)", {"supplier": supplier}) \
        if supplier else ("", {})
    window = {"dfrom": period["from"], "dto": period["to"], **base}
    range_receipts = repo.receipts(
        conn, tenant, 'g."receiptDate" BETWEEN CAST(:dfrom AS date) AND CAST(:dto AS date)'
        + extra.format(a="g"), window, 'ORDER BY g."receiptDate" DESC, g.code DESC')
    range_bills = repo.bills(
        conn, tenant, 'b."billDate" BETWEEN CAST(:dfrom AS date) AND CAST(:dto AS date)'
        + extra.format(a="b"), window, 'ORDER BY b."billDate" DESC, b.code DESC')
    order_ids = _ids([r["purchaseOrderId"] for r in range_receipts]
                     + [b["purchaseOrderId"] for b in range_bills])
    if order_ids:
        by_order = {"orders": order_ids}
        order_receipts = repo.receipts(
            conn, tenant, 'g."purchaseOrderId" = ANY(CAST(:orders AS uuid[]))', by_order)
        order_bills = repo.bills(conn, tenant,
                                 'b."purchaseOrderId" = ANY(CAST(:orders AS uuid[]))', by_order)
        orders = repo.orders(conn, tenant, order_ids)
    else:
        order_receipts, order_bills, orders = [], [], []
    invoice_receipts = _receipts_for_bills(conn, tenant, range_bills)

    def unique(rows):
        return list({str(r["id"]): r for r in rows}.values())

    receipts = unique(range_receipts + order_receipts + invoice_receipts)
    bills = unique(range_bills + order_bills)
    supplier_ids = _ids([r["supplierId"] for r in receipts] + [b["supplierId"] for b in bills]
                        + [o["supplierId"] for o in orders])
    names = {}
    if supplier_ids:
        names = repo.supplier_names(conn, tenant, supplier_ids)

    tolerance = {"percent": query["tolerancePercent"] if query.get("tolerancePercent") is not None
                 else matching.DEFAULT_PERCENT,
                 "amount": query["toleranceAmount"] if query.get("toleranceAmount") is not None
                 else matching.DEFAULT_AMOUNT}
    rows = matching.match_purchases([_po(o) for o in orders], [_grn(r) for r in receipts],
                                    [_bill(b) for b in bills], names, tolerance)
    kept = [r for r in rows if r["status"] == query["status"]] if query.get("status") else rows
    limit = query["limit"] if query.get("limit") is not None else 200
    return plain({
        "period": period, "tolerance": tolerance, "rows": kept[:limit],
        "matchedRowCount": len(kept), "totals": matching.summarise_matches(rows),
        "truncated": len(range_receipts) >= DOCUMENT_CAP or len(range_bills) >= DOCUMENT_CAP
        or len(kept) > limit})


def _receipts_for_bills(conn, tenant: str, bills: list) -> list:
    """Receipts a bill in the window names by invoice number, taken in before the window."""
    numbers = _ids(matching.normalise_invoice_no(b["supplierBillNo"]) or None for b in bills)
    suppliers = _ids(b["supplierId"] for b in bills)
    if not numbers or not suppliers:
        return []
    return repo.receipts(
        conn, tenant, 'g."supplierId" = ANY(CAST(:suppliers AS uuid[])) AND REGEXP_REPLACE('
        'UPPER(TRIM(g."supplierInvoiceNo")), \'[[:space:]/-]+\', \'\', \'g\') = ANY(:numbers)',
        {"suppliers": suppliers, "numbers": numbers})

"""Deliveries as documents, and the number the next one will get."""

from datetime import UTC, datetime, time

from fastapi import Request
from sqlalchemy.engine import Connection

from app.common.filters.errors import not_found
from app.core.jsnum import local_iso
from app.core.pharmacy_common import entity, find, num
from app.core.pharmacy_values import round2
from app.modules.pharmacy_accounting.service.pharmacy_accounting_rules_service import financial_year_of
from app.modules.pharmacy_core_receipts.repository import pharmacy_core_receipts_repository as repo
from app.modules.pharmacy_core_receipts.entity.pharmacy_core_receipts_entity import COVERAGE_NOTE, RECEIPTS
from app.modules.pharmacy_core_writeoffs.service.pharmacy_core_writeoffs_service import user_names

def _related(conn, table: str, row_id) -> dict | None:
    return repo.related(conn, table, row_id)


def _purchase_unit(conn, receipt_id) -> str | None:
    """The one pack label every line of the delivery shares, else none."""
    row = repo.purchase_unit_labels(conn, receipt_id)
    return row["label"] if row["labels"] == 1 else None


def listing(conn: Connection, tenant_id: str, query: dict) -> dict:
    receipts, total = repo.list_receipts(conn, tenant_id, query)
    names = user_names(conn, [r["receivedBy"] for r in receipts])
    rows = []
    for receipt in receipts:
        shown = entity(receipt)
        rows.append({
            **{k: shown[k] for k in ("id", "code", "receiptDate", "supplierId", "supplierName",
                                     "supplierInvoiceNo", "supplierInvoiceDate",
                                     "purchaseOrderId")},
            "purchaseOrderCode": receipt["orderCode"], "chargedQty": receipt["chargedQty"],
            "freeQty": receipt["freeQty"],
            "purchaseUnitLabel": _purchase_unit(conn, receipt["id"]),
            "totalValue": num(receipt["totalValue"]), "lineCount": receipt["lineCount"],
            "receivedBy": shown["receivedBy"],
            "receivedByName": names.get(str(receipt["receivedBy"]))
            if receipt["receivedBy"] else None,
            "notes": receipt["notes"], "updatedAt": shown["updatedAt"]})
    earliest = repo.earliest_receipt_date(conn, tenant_id)
    return {
        "rows": rows, "totalCount": total, "truncated": total > len(receipts),
        "totals": {"receiptCount": total,
                   "totalValue": round2(sum(num(r["totalValue"]) for r in receipts)),
                   "freeQty": sum(r["freeQty"] for r in receipts)},
        # A raw date: node reads it as local midnight.
        "registerBeginsOn": local_iso(datetime.combine(earliest, time())) if earliest else None,
        "coverageNote": COVERAGE_NOTE}


def one(conn: Connection, tenant_id: str, receipt_id: str) -> dict:
    receipt = find(conn, RECEIPTS, tenant_id, receipt_id)
    if not receipt:
        raise not_found("Goods receipt not found")
    items = []
    for line in repo.receipt_items(conn, receipt_id):
        medicine = _related(conn, "pharmacy_medicines", line["medicineId"]) or {}
        items.append({
            **entity(line), "salesUnitLabel": medicine.get("salesUnitLabel") or None,
            "purchaseUnitLabel": medicine.get("purchaseUnitLabel") or None,
            "unitsPerPurchaseUnit": max(1, num(medicine.get("unitsPerPurchaseUnit")) or 1)})
    return {**entity(receipt),
            "supplier": entity(_related(conn, "pharmacy_suppliers", receipt["supplierId"])),
            "purchaseOrder": entity(_related(conn, "pharmacy_purchase_orders",
                                             receipt["purchaseOrderId"])),
            "items": items}


def next_number(conn: Connection, request: Request, tenant_id: str, query: dict) -> dict:
    """A preview: nothing is reserved."""
    settings = repo.pos_settings(conn, tenant_id) or {}
    prefix = (settings.get("grnPrefix") or "").strip() or "GRN-"
    start = int(settings.get("grnStartNumber") or 1) or 1
    yearly, per_branch = bool(settings.get("grnYearlySeries")), bool(
        settings.get("grnBranchSeries"))
    branch_id, branch_code = None, None
    if per_branch:
        if query.get("pharmacyId"):
            counter = find(conn, "pharmacy_locations", tenant_id, query["pharmacyId"])
            branch_id = counter["branchId"] if counter else None
        elif not query.get("warehouseId"):
            branch_id = request.headers.get("x-active-branch-id") or None
        if branch_id:
            branch = _related(conn, "branches", branch_id)
            branch_code = branch["code"] if branch else None
    on = query.get("receiptDate") or datetime.now(UTC).date().isoformat()
    year = financial_year_of(on[:10]) if yearly else None
    counter = repo.grn_counter(conn, tenant_id, branch_id, year)
    sequence = max((counter["lastNumber"] if counter else 0) + 1, max(1, start))
    code = prefix
    if per_branch and (branch_code or "").strip():
        code += f"{branch_code.strip().upper()}/"
    if year:
        code += f"{year}/"
    return {"code": f"{code}{sequence:06d}"}

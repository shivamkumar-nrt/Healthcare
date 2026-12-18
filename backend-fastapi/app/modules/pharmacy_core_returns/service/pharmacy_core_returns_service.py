"""Purchase returns: the stock leaves (or comes back) with the debit note, in one transaction."""

from datetime import UTC, datetime

from fastapi import Request
from sqlalchemy.engine import Connection

from app.core import pharmacy_auto_post
from app.core import pharmacy_stock as stock
from app.core.branches import resolve_scope
from app.core.pharmacy_common import entity, journal, num
from app.core.pharmacy_values import next_code, round2
from app.common.filters.errors import bad_request, forbidden, not_found
from app.modules.pharmacy_accounting.service.pharmacy_accounting_rules_service import financial_year_of
from app.modules.pharmacy_core_returns.repository import pharmacy_core_returns_repository as repo
from app.modules.pharmacy_core_returns.entity.pharmacy_core_returns_entity import (  # noqa: F401  (REASONS/STATUSES re-exported)
    AMOUNTS,
    ITEM_NUMBERS,
    NOTE_NUMBERS,
    REASONS,
    STATUSES,
    SUPPLIER_NUMBERS,
)
from app.modules.pharmacy_core_writeoffs.service.pharmacy_core_writeoffs_service import _held_location


def _numbers(row: dict, fields: tuple) -> dict:
    return {**row, **{f: num(row[f]) for f in fields if row.get(f) is not None}}


def _items(conn, note_id) -> list:
    return repo.items_of(conn, note_id)


def _supplier(conn, supplier_id) -> dict | None:
    return repo.supplier_by_id(conn, supplier_id)


def _loaded(conn, tenant_id: str, note_id) -> dict:
    note = repo.find_note(conn, tenant_id, note_id)
    return {**entity(note), "items": [entity(x) for x in _items(conn, note_id)],
            "supplier": entity(_supplier(conn, note["supplierId"]))}


def _write_branch(conn, request: Request, user) -> str | None:
    """resolveWriteBranchId with no branch or counter named: the read interceptor's rule."""
    scope = resolve_scope(conn, user)
    active = (request.headers.get("x-active-branch-id") or "").strip()
    if active and active in scope.branch_ids:
        return active
    if scope.tenant_wide:
        return None
    if not scope.branch_ids:
        raise forbidden("You are not assigned to any branch. Ask an admin to add you to one.")
    return scope.branch_ids[0]


def _move(conn, user, medicine: dict, item: dict, qty: int, note: dict, kind: str, reason: str,
          notes: str | None, unit_price: float) -> None:
    stock.apply_batch_delta(conn, user, medicine, item["batchId"], qty, {
        "type": kind, "referenceType": "Purchase Return", "referenceId": note["id"],
        "referenceCode": note["noteNumber"], "reason": reason, "notes": notes,
        "unitPrice": unit_price,
        "location": _held_location(conn, user.tenant_id, item["batchId"])})


def create(conn: Connection, request: Request, user, dto: dict) -> dict:
    tenant = user.tenant_id
    supplier = repo.find_supplier(conn, tenant, dto["supplierId"])
    if not supplier or not supplier["isActive"]:
        raise bad_request("Supplier does not exist in tenant scope.")
    today = datetime.now(UTC).date().isoformat()
    year = financial_year_of(today)
    sequence = next_code(conn, tenant, "PRN", None, year)
    note = repo.insert_note(conn, {
        "tenantId": tenant, "branchId": _write_branch(conn, request, user),
        "noteNumber": f"DN/{year}/{sequence:06d}", "financialYear": year, "noteDate": today,
        "supplierId": supplier["id"], "supplierGstin": supplier["gstin"],
        "purchaseOrderId": dto.get("purchaseOrderId"),
        "supplierInvoiceNo": (dto.get("supplierInvoiceNo") or "").strip() or None,
        "reason": dto["reason"], "status": "Sent", "createdByUserId": user.id,
        "notes": (dto.get("notes") or "").strip() or None})

    totals = {f: 0.0 for f in AMOUNTS}
    for line in dto["items"]:
        qty = int(line["qty"])
        batch = repo.find_batch(conn, tenant, line["batchId"])
        if not batch:
            raise bad_request("Batch not found for return line.")
        if qty > (batch["stockQty"] or 0):
            raise bad_request(f"Cannot return {qty} of batch {batch['batchNo']}; only"
                              f" {batch['stockQty']} on hand.")
        medicine = repo.medicine_by_id(conn, batch["medicineId"])
        price = line.get("unitPrice")
        price = num(batch["purchasePrice"]) if price is None else price
        taxable = round2(price * qty)
        rate = num(medicine["gstPercent"]) if medicine else 0
        # NestJS asks for the supplier's state with no buyer state, so it is never inter-state.
        half = round2(taxable * rate / 100 / 2)
        amounts = {"taxableValue": taxable, "cgstAmount": half, "sgstAmount": half,
                   "igstAmount": 0, "totalAmount": round2(taxable + half * 2)}
        item = repo.insert_item(conn, {
            "tenantId": tenant, "purchaseReturnId": note["id"], "medicineId": batch["medicineId"],
            "medicineName": medicine["name"] if medicine else "Unknown", "batchId": batch["id"],
            "batchNo": batch["batchNo"], "expiryDate": batch["expiryDate"],
            "hsnCode": medicine["hsnCode"] if medicine else None, "qty": qty, "unitPrice": price,
            "gstPercent": rate, **amounts})
        for field in AMOUNTS:
            totals[field] = round2(totals[field] + amounts[field])
        if medicine:
            _move(conn, user, medicine, item, qty, note, "Stock Out",
                  f"Returned to supplier — {dto['reason']}",
                  (dto.get("notes") or "").strip() or None, price)

    saved = repo.update_note(conn, note, totals)
    pharmacy_auto_post.purchase_return(conn, tenant, saved, user.id)
    journal(conn, request, user, "CREATE", "pharmacy_purchase_return", saved["id"], None,
            {**entity(saved), **totals})
    return _loaded(conn, tenant, saved["id"])


def _locked(conn, tenant_id: str, note_id: str) -> dict:
    note = repo.find_note(conn, tenant_id, note_id, lock=True)
    if not note:
        raise not_found("Purchase return not found")
    return note


def cancel(conn: Connection, request: Request, user, note_id: str, reason: str | None) -> dict:
    tenant = user.tenant_id
    note = _locked(conn, tenant, note_id)
    if note["status"] == "Cancelled":
        raise bad_request(f"{note['noteNumber']} is already cancelled.")
    if num(note["settledAmount"]) > 0:
        raise bad_request(f"{note['noteNumber']} has {num(note['settledAmount']):.2f} recovered"
                          " against it and cannot be cancelled.")
    items = _items(conn, note["id"])
    before = {**entity(note), "items": [entity(x) for x in items]}
    why = (reason or "").strip()
    for item in items:
        if item["qty"] <= 0:
            continue
        medicine = repo.find_medicine(conn, tenant, item["medicineId"])
        if not medicine:
            continue
        _move(conn, user, medicine, item, -item["qty"], note, "Stock In",
              f"Purchase return {note['noteNumber']} cancelled", why or None,
              num(item["unitPrice"]))
    cancelled = f"Cancelled: {why}" if why else "Cancelled"
    saved = repo.update_note(conn, note, {
        "status": "Cancelled", "notes": "\n".join(filter(None, [note["notes"], cancelled]))})
    pharmacy_auto_post.purchase_return(conn, tenant, saved, user.id)
    journal(conn, request, user, "UPDATE", "pharmacy_purchase_return", saved["id"], before,
            {**entity(saved), "items": before["items"]})
    return _loaded(conn, tenant, saved["id"])


def settle(conn: Connection, user, note_id: str, amount: float) -> dict:
    note = _locked(conn, user.tenant_id, note_id)
    settled = round2(num(note["settledAmount"]) + amount)
    if settled > num(note["totalAmount"]):
        raise bad_request("Settled amount cannot exceed the value of the debit note.")
    saved = repo.update_note(conn, note, {
        "settledAmount": settled,
        "status": "Settled" if settled >= num(note["totalAmount"]) else "Sent"})
    return {**entity(saved), "settledAmount": settled}


def listing(conn: Connection, tenant_id: str, query: dict) -> list:
    notes = repo.list_notes(conn, tenant_id, query)
    out = []
    for note in notes:
        items = []
        for item in _items(conn, note["id"]):
            medicine = repo.medicine_units(conn, item["medicineId"]) or {}
            per_pack = num(medicine.get("unitsPerPurchaseUnit"))
            items.append({
                **_numbers(entity(item), ITEM_NUMBERS),
                "unitLabel": medicine.get("salesUnitLabel") or None,
                "packLabel": medicine.get("purchaseUnitLabel") or None,
                "unitsPerPack": per_pack if per_pack and per_pack > 0 else None,
                "salesUnitLabel": medicine.get("salesUnitLabel") or None,
                "purchaseUnitLabel": medicine.get("purchaseUnitLabel") or None,
                "unitsPerPurchaseUnit": max(1, per_pack or 1)})
        supplier = entity(_supplier(conn, note["supplierId"]))
        out.append({**_numbers(entity(note), NOTE_NUMBERS), "items": items,
                    "supplier": supplier and _numbers(supplier, SUPPLIER_NUMBERS)})
    return out

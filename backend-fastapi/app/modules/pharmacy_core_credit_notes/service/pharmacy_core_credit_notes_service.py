"""Credit note register business logic."""

from app.core.pharmacy_common import entity, num
from app.modules.pharmacy_core_credit_notes.repository import pharmacy_core_credit_notes_repository as repo
from app.modules.pharmacy_core_credit_notes.entity.pharmacy_core_credit_notes_entity import (
    FILTERS, ITEMS_TABLE, ITEM_NUMBERS, NOTE_NUMBERS, REFUNDS_TABLE)


def _numbers(row: dict, fields: tuple) -> dict:
    return {**entity(row), **{f: num(row[f]) for f in fields if row.get(f) is not None}}


def _item(conn, row: dict) -> dict:
    medicine = repo.find_medicine_units(conn, row["medicineId"]) or {}
    return {**_numbers(row, ITEM_NUMBERS),
            "unitLabel": medicine.get("salesUnitLabel") or None, "packLabel": None,
            "unitsPerPack": None, "salesUnitLabel": medicine.get("salesUnitLabel") or None,
            "purchaseUnitLabel": medicine.get("purchaseUnitLabel") or None,
            "unitsPerPurchaseUnit": max(1, num(medicine.get("unitsPerPurchaseUnit")) or 1)}


def _paid_back(conn, note: dict) -> list:
    """The payouts' methods; a note older than payout rows is read off itself."""
    recorded = [(p["method"] or "").strip() for p in repo.children(
        conn, REFUNDS_TABLE, note["id"], 'ORDER BY "createdAt"')]
    methods = [m for m in recorded if m]
    method = (note["refundMethod"] or "").strip()
    if not methods and num(note["refundedAmount"]) > 0 and method not in (
            "", "Adjust against due"):
        methods = [method]
    return list(dict.fromkeys(methods))


def list_notes(engine, tenant_id: str, query: dict) -> list:
    where, params = ['"tenantId" = :t', '"deletedAt" IS NULL'], {"t": tenant_id}
    for key, clause in FILTERS:
        if query.get(key):
            where.append(clause)
            params[key] = query[key]
    with engine.connect() as conn:
        notes = repo.find_notes(conn, where, params)
        return [{**_numbers(note, NOTE_NUMBERS),
                 "items": [_item(conn, i) for i in repo.children(conn, ITEMS_TABLE, note["id"])],
                 "paidBackMethods": _paid_back(conn, note)} for note in notes]

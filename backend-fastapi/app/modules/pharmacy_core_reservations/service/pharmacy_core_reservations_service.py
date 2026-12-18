"""Holds on stock: what is held, what has been paid for, and putting it back."""

from datetime import datetime

from fastapi import Request
from sqlalchemy.engine import Connection

from app.common.filters.errors import bad_request, not_found
from app.core.pharmacy_common import assert_record_branch, entity, journal, num
from app.core.pharmacy_values import round2
from app.modules.pharmacy_core_reservations.repository import pharmacy_core_reservations_repository as repo
from app.modules.pharmacy_core_reservations.entity.pharmacy_core_reservations_entity import HOLDING, TABLE
from app.modules.pharmacy_core_reservations.repository.pharmacy_core_reservations_repository import update


def _items(conn, reservation_id) -> list:
    return repo.items(conn, reservation_id)


def _delivery_charge(conn, tenant_id: str, reservation_id) -> float:
    charge = 0
    for order in repo.delivery_orders(conn, tenant_id, reservation_id):
        value = round2(max(0, num(order["deliveryCharge"])))
        if value > 0:
            charge = value
    return charge


def _units(conn, tenant_id: str, medicine_id) -> dict:
    medicine = repo.find_medicine(conn, tenant_id, medicine_id) or {}
    return {"salesUnitLabel": medicine.get("salesUnitLabel") or None,
            "purchaseUnitLabel": medicine.get("purchaseUnitLabel") or None,
            "unitsPerPurchaseUnit": max(1, num(medicine.get("unitsPerPurchaseUnit")) or 1)}


def listing(conn: Connection, tenant_id: str, query: dict) -> list:
    where, params = ['"tenantId" = :t', '"deletedAt" IS NULL'], {"t": tenant_id}
    for key in ("status", "patientId", "branchId", "pharmacyId"):
        if query.get(key):
            where.append(f'"{key}" = :{key}')
            params[key] = query[key]
    rows = repo.list_reservations(conn, where, params)
    return [{**entity(row), "deliveryCharge": _delivery_charge(conn, tenant_id, row["id"]),
             "items": [{**entity(i), **_units(conn, tenant_id, i["medicineId"])}
                       for i in _items(conn, row["id"])]} for row in rows]


def list_reservations(engine, tenant_id: str, query: dict) -> list:
    with engine.connect() as conn:
        return listing(conn, tenant_id, query)


def write(engine, act, body: dict):
    """Run one reservation change in a transaction."""
    with engine.begin() as conn:
        return act(conn, body)


def _load(conn, request: Request, user, reservation_id: str) -> tuple[dict, list]:
    row = repo.find(conn, user.tenant_id, reservation_id, lock=True)
    if not row:
        raise not_found("Reservation not found.")
    assert_record_branch(conn, user, row["branchId"])
    return row, [entity(i) for i in _items(conn, row["id"])]


def _save(conn, request: Request, user, row: dict, items: list, values: dict) -> dict:
    before = {**entity(row), "items": items}
    saved = {**entity(update(conn, TABLE, row, values)), "items": items}
    journal(conn, request, user, "UPDATE", "pharmacy_stock_reservation", saved["id"], before,
            saved)
    return saved


def mark_paid(conn: Connection, request: Request, user, reservation_id: str,
              reference: str | None) -> dict:
    row, items = _load(conn, request, user, reservation_id)
    if row["paymentStatus"] == "paid":
        return {**entity(row), "items": items}
    if row["status"] not in HOLDING:
        raise bad_request(f"This reservation is {row['status'].lower()} and can no longer take a"
                          " payment.")
    return _save(conn, request, user, row, items, {
        "paymentStatus": "paid", "paidAt": datetime.now(),
        "paymentReference": None if reference is None else reference.strip()[:120],
        "status": "Paid"})


def _close_links(conn, user, reservation_id) -> None:
    """Open links are left for Reconcile: this port never calls the gateway."""
    for link in repo.created_links(conn, user.tenant_id, reservation_id):
        update(conn, "pharmacy_payment_links", link,
               {"status": "superseded", "updatedBy": user.id})


def release(conn: Connection, request: Request, user, reservation_id: str, reason: str) -> dict:
    row, items = _load(conn, request, user, reservation_id)
    if row["status"] not in HOLDING:
        raise bad_request(f"This reservation is already {row['status'].lower()}; there is nothing"
                          " left to release.")
    saved = _save(conn, request, user, row, items, {
        "status": "Released", "releasedAt": datetime.now(),
        "releaseReason": reason.strip()[:500]})
    _close_links(conn, user, row["id"])
    return saved

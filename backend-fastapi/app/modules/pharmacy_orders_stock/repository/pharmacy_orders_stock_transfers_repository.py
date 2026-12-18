"""All SQL for stock transfers. Receives an open connection; owns no transactions."""

from app.core.pharmacy_common import fetch_all, fetch_one
from app.modules.pharmacy_orders_stock.entity.pharmacy_orders_stock_entity import TRANSFERS


def live(conn, table: str, row_id) -> dict | None:
    """A joined relation: a deleted row joins to nothing."""
    return fetch_one(conn, f'SELECT * FROM {table} WHERE id = :i AND "deletedAt" IS NULL',
                     i=row_id) if row_id else None


def pharmacy_branch(conn, tenant: str, pharmacy_id) -> dict | None:
    return fetch_one(conn, 'SELECT "branchId" FROM pharmacy_locations WHERE id = :i'
                           ' AND "tenantId" = :t', i=pharmacy_id, t=tenant)


def find(conn, tenant: str, transfer_id, lock: bool = False) -> dict | None:
    return fetch_one(conn, f'SELECT * FROM {TRANSFERS} WHERE id = :i AND "tenantId" = :t'
                           f' AND "deletedAt" IS NULL{" FOR UPDATE" if lock else ""}',
                     i=transfer_id, t=tenant)


def in_transit_rows(conn, where: list, params: dict) -> list:
    return fetch_all(conn, f"SELECT * FROM {TRANSFERS} WHERE {' AND '.join(where)}"
                           ' ORDER BY "dispatchedAt" LIMIT 500', **params)


def locked_batch(conn, tenant: str, batch_id) -> dict | None:
    return fetch_one(conn, 'SELECT * FROM pharmacy_medicine_batches WHERE id = :i AND'
                           ' "tenantId" = :t AND "deletedAt" IS NULL FOR UPDATE',
                     i=batch_id, t=tenant)


def gst_profile(conn, tenant: str) -> dict | None:
    return fetch_one(conn, 'SELECT * FROM pharmacy_gst_profiles WHERE "tenantId" = :t AND'
                           ' "isActive" AND "branchId" IS NULL AND "deletedAt" IS NULL LIMIT 1',
                     t=tenant)


def place(conn, tenant: str, table: str, row_id) -> dict | None:
    return fetch_one(conn, f'SELECT * FROM {table} WHERE id = :i AND "tenantId" = :t'
                           ' AND "deletedAt" IS NULL', i=row_id, t=tenant)


def find_medicine(conn, tenant: str, medicine_id) -> dict | None:
    return fetch_one(conn, 'SELECT * FROM pharmacy_medicines WHERE id = :i AND'
                           ' "tenantId" = :t AND "deletedAt" IS NULL', i=medicine_id, t=tenant)

"""Pharmacy stock takes SQL."""

from app.core.pharmacy_common import fetch_all, fetch_one, find, insert, update
from app.modules.pharmacy_core_stocktakes.entity.pharmacy_core_stocktakes_entity import LINES, TAKES


def lines_of(conn, take_id) -> list[dict]:
    return fetch_all(conn, f'SELECT * FROM {LINES} WHERE "stockTakeId" = :i AND "deletedAt" IS NULL',
                     i=take_id)


def find_take(conn, tenant_id, take_id, lock: bool = False):
    return find(conn, TAKES, tenant_id, take_id, lock=lock)


def find_line(conn, tenant_id, line_id):
    return find(conn, LINES, tenant_id, line_id)


def find_department_store(conn, tenant_id, store_id):
    return find(conn, "pharmacy_department_stores", tenant_id, store_id)


def find_medicine(conn, tenant_id, medicine_id):
    return find(conn, "pharmacy_medicines", tenant_id, medicine_id)


def live_related(conn, tenant_id, table, row_id):
    """`table` is always a literal from our own code."""
    return fetch_one(conn, f'SELECT * FROM {table} WHERE id = :i AND "tenantId" = :t'
                           ' AND "deletedAt" IS NULL', i=row_id, t=tenant_id)


def batch_totals(conn, tenant_id) -> list[dict]:
    return fetch_all(conn, 'SELECT id AS "batchId", "medicineId", "stockQty"'
                           ' FROM pharmacy_medicine_batches WHERE "tenantId" = :t'
                           ' AND "stockQty" <> 0 AND "deletedAt" IS NULL', t=tenant_id)


def location_balances(conn, tenant_id, where, params) -> list[dict]:
    return fetch_all(conn, 'SELECT "batchId", "medicineId", "stockQty"'
                           ' FROM pharmacy_stock_balances WHERE "tenantId" = :t'
                           f' AND "deletedAt" IS NULL AND {where}', t=tenant_id, **params)


def insert_take(conn, values: dict) -> dict:
    return insert(conn, TAKES, values)


def insert_line(conn, values: dict) -> dict:
    return insert(conn, LINES, values)


def update_line(conn, line, values: dict) -> dict:
    return update(conn, LINES, line, values)


def update_take(conn, take, values: dict) -> dict:
    return update(conn, TAKES, take, values)


def list_takes(conn, tenant_id, status, branch_filter, branch) -> list[dict]:
    where, params = ['"tenantId" = :t', '"deletedAt" IS NULL'], {"t": tenant_id}
    if status:
        where.append("status = :status")
        params["status"] = status
    if branch_filter:
        where.append(
            '("pharmacyId" IN (SELECT id FROM pharmacy_locations WHERE "tenantId" = :t'
            ' AND "branchId" = :b AND "deletedAt" IS NULL) OR "departmentStoreId" IN (SELECT id'
            ' FROM pharmacy_department_stores WHERE "tenantId" = :t AND "branchId" = :b'
            ' AND "deletedAt" IS NULL))')
        params["b"] = branch
    return fetch_all(conn, f"SELECT * FROM {TAKES} WHERE {' AND '.join(where)}"
                           ' ORDER BY "startedAt" DESC LIMIT 100', **params)


def name_of(conn, tenant_id, table, row_id):
    return fetch_one(conn, f'SELECT name FROM {table} WHERE id = :i AND "tenantId" = :t',
                     i=row_id, t=tenant_id)


def medicine_any(conn, tenant_id, medicine_id):
    return fetch_one(conn, 'SELECT * FROM pharmacy_medicines WHERE id = :i'
                           ' AND "tenantId" = :t', i=medicine_id, t=tenant_id)

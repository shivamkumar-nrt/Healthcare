"""All SQL for vials. Receives an open connection; owns no transactions."""

from app.core.pharmacy_common import entity, fetch_all, fetch_one
from app.modules.pharmacy_core_vials.entity.pharmacy_core_vials_entity import VIALS


def relation(conn, table: str, tenant_id: str, row_id) -> dict | None:
    return entity(fetch_one(conn, f'SELECT * FROM {table} WHERE id = :i AND "tenantId" = :t'
                                  ' AND "deletedAt" IS NULL', i=row_id, t=tenant_id))


def list_open(conn, tenant_id: str, query: dict) -> list[dict]:
    where, params = ['"tenantId" = :t', '"deletedAt" IS NULL'], {"t": tenant_id}
    for key in ("medicineId", "batchId"):
        if query.get(key):
            where.append(f'"{key}" = :{key}')
            params[key] = query[key]
    if not query.get("includeClosed"):
        where.append('NOT "isClosed"')
    return fetch_all(conn, f"SELECT * FROM {VIALS} WHERE {' AND '.join(where)}"
                           ' ORDER BY "beyondUseDate", "openedAt"', **params)


def open_vials_of_medicine(conn, tenant_id: str, medicine_id) -> list[dict]:
    return fetch_all(conn, f'SELECT * FROM {VIALS} WHERE "tenantId" = :t AND "medicineId" = :m'
                           ' AND NOT "isClosed" AND "deletedAt" IS NULL FOR UPDATE',
                     t=tenant_id, m=medicine_id)


def active_batches_of_medicine(conn, tenant_id: str, medicine_id) -> list[dict]:
    return fetch_all(conn, 'SELECT * FROM pharmacy_medicine_batches WHERE "tenantId" = :t'
                           ' AND "medicineId" = :m AND status::text = \'Active\''
                           ' AND "deletedAt" IS NULL', t=tenant_id, m=medicine_id)


def all_open_vials(conn, tenant_id: str) -> list[dict]:
    return fetch_all(conn, f'SELECT * FROM {VIALS} WHERE "tenantId" = :t AND NOT "isClosed"'
                           ' AND "deletedAt" IS NULL FOR UPDATE', t=tenant_id)

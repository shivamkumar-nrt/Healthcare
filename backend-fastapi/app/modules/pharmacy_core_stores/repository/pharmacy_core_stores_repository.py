"""All SQL for department stores, indents and consumptions. Owns no transactions."""

from app.core.pharmacy_common import fetch_all, fetch_one
from app.modules.pharmacy_core_stores.entity.pharmacy_core_stores_entity import STORES


def related(conn, table: str, tenant_id: str, row_id) -> dict | None:
    """A live row of one clinic by id (a soft-deleted row is None)."""
    return fetch_one(conn, f'SELECT * FROM {table} WHERE id = :i AND "tenantId" = :t'
                           ' AND "deletedAt" IS NULL', i=row_id, t=tenant_id)


def list_stores(conn, tenant_id: str, include_inactive: bool) -> list[dict]:
    active = "" if include_inactive else ' AND "isActive"'
    return fetch_all(conn, f'SELECT * FROM {STORES} WHERE "tenantId" = :t AND "deletedAt" IS NULL'
                           f'{active} ORDER BY name', t=tenant_id)


def ward_with_branch(conn, tenant_id: str, ward_id: str) -> dict | None:
    return fetch_one(
        conn, 'SELECT w.id, w.name, b."branchId" FROM hospital_wards w'
              ' JOIN hospital_floors f ON f.id = w."floorId"'
              ' JOIN hospital_buildings b ON b.id = f."buildingId"'
              ' WHERE w.id = :w AND w."tenantId" = :t AND w."deletedAt" IS NULL',
        w=ward_id, t=tenant_id)


def store_of_ward(conn, tenant_id: str, ward_id: str) -> dict | None:
    return fetch_one(conn, f'SELECT id, name FROM {STORES} WHERE "tenantId" = :t AND "wardId" = :w'
                           ' AND "deletedAt" IS NULL LIMIT 1', t=tenant_id, w=ward_id)


def store_code_taken(conn, tenant_id: str, code: str) -> dict | None:
    return fetch_one(conn, f'SELECT 1 AS x FROM {STORES} WHERE "tenantId" = :t AND code = :c'
                           ' AND "deletedAt" IS NULL LIMIT 1', t=tenant_id, c=code)


def on_hand(conn, tenant_id: str, store_id) -> dict:
    return fetch_one(
        conn, 'SELECT COALESCE(SUM("stockQty"), 0) AS q FROM pharmacy_stock_balances'
              ' WHERE "tenantId" = :t AND "departmentStoreId" = :s AND "deletedAt" IS NULL',
        t=tenant_id, s=store_id)


def store_balances(conn, tenant_id: str, store_id: str) -> list[dict]:
    return fetch_all(conn, 'SELECT * FROM pharmacy_stock_balances WHERE "tenantId" = :t'
                           ' AND "departmentStoreId" = :s AND "deletedAt" IS NULL'
                           ' ORDER BY "createdAt"', t=tenant_id, s=store_id)


def indent_items(conn, indent_id) -> list[dict]:
    return fetch_all(conn, 'SELECT * FROM pharmacy_indent_items WHERE "indentId" = :i'
                           ' AND "deletedAt" IS NULL ORDER BY "createdAt", id', i=indent_id)


def list_indents(conn, tenant_id: str, query: dict) -> list[dict]:
    where, params = ['"tenantId" = :t', '"deletedAt" IS NULL'], {"t": tenant_id}
    for key in ("departmentStoreId", "branchId", "status"):
        if query.get(key):
            where.append(f'"{key}" = :{key}')
            params[key] = query[key]
    limit = query.get("limit")
    params["n"] = min(200, max(1, 50 if limit is None else int(limit)))
    return fetch_all(conn, f"SELECT * FROM pharmacy_indents WHERE {' AND '.join(where)}"
                           ' ORDER BY "requestedAt" DESC LIMIT :n', **params)


def medicine_any(conn, tenant_id: str, medicine_id) -> dict | None:
    """A medicine of this clinic, soft-deleted or not."""
    return fetch_one(conn, 'SELECT * FROM pharmacy_medicines WHERE id = :i'
                           ' AND "tenantId" = :t', i=medicine_id, t=tenant_id)


def active_medicines(conn, tenant_id: str, ids: list) -> list[dict]:
    return fetch_all(conn, 'SELECT id, name FROM pharmacy_medicines WHERE "tenantId" = :t'
                           ' AND id = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL'
                           ' AND "isActive"', t=tenant_id, ids=ids)


def list_consumptions(conn, tenant_id: str, query: dict) -> list[dict]:
    where, params = ['"tenantId" = :t', '"deletedAt" IS NULL'], {"t": tenant_id}
    for key in ("departmentStoreId", "procedureRecordId", "reason"):
        if query.get(key):
            where.append(f'"{key}" = :{key}')
            params[key] = query[key]
    limit = query.get("limit")
    params["n"] = min(500, max(1, 100 if limit is None else int(limit)))
    return fetch_all(conn, f"SELECT * FROM pharmacy_consumptions WHERE {' AND '.join(where)}"
                           ' ORDER BY "consumedAt" DESC LIMIT :n', **params)


def procedure_consumptions(conn, tenant_id: str, record_id: str) -> list[dict]:
    return fetch_all(conn, 'SELECT * FROM pharmacy_consumptions WHERE "tenantId" = :t'
                           ' AND "procedureRecordId" = :p AND "deletedAt" IS NULL'
                           ' ORDER BY "consumedAt"', t=tenant_id, p=record_id)

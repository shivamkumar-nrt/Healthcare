"""All SQL for storage locations and shelf placements. Receives an open connection."""

from sqlalchemy import text

from app.core.pharmacy_common import fetch_all, fetch_one, find, insert, scalar, soft_delete, update
from app.modules.pharmacy_core_storage.entity.pharmacy_core_storage_entity import MEDICINES, PLACEMENTS, TABLE


def find_location(conn, tenant_id: str, location_id, lock: bool = False):
    return find(conn, TABLE, tenant_id, location_id, lock=lock)


def find_medicine(conn, tenant_id: str, medicine_id, lock: bool = False):
    return find(conn, MEDICINES, tenant_id, medicine_id, lock=lock)


def branch_nodes(conn, tenant_id: str, branch_id) -> list:
    return fetch_all(conn, f'SELECT * FROM {TABLE} WHERE "tenantId" = :t AND "branchId" = :b'
                           ' AND "deletedAt" IS NULL', t=tenant_id, b=branch_id)


def list_all(conn, tenant_id: str, branch_id, include_inactive) -> list:
    where, params = ['"tenantId" = :t', '"deletedAt" IS NULL'], {"t": tenant_id}
    if branch_id:
        where.append('"branchId" = :b')
        params["b"] = branch_id
    if not include_inactive:
        where.append('"isActive"')
    return fetch_all(conn, f"SELECT * FROM {TABLE} WHERE {' AND '.join(where)}", **params)


def code_taken(conn, tenant_id: str, branch_id, full_code: str):
    return fetch_one(conn, f'SELECT id FROM {TABLE} WHERE "tenantId" = :t AND "branchId" = :b'
                           ' AND "fullCode" = :c AND "deletedAt" IS NULL',
                     t=tenant_id, b=branch_id, c=full_code)


def insert_location(conn, values: dict) -> dict:
    return insert(conn, TABLE, values)


def update_location(conn, node: dict, values: dict) -> dict:
    return update(conn, TABLE, node, values)


def recode_medicines(conn, tenant_id: str, location_id, code: str) -> None:
    conn.execute(text('UPDATE pharmacy_medicines SET "rackLocation" = :code, "updatedAt" = now()'
                      ' WHERE "tenantId" = :t AND "storageLocationId" = :l'
                      ' AND "deletedAt" IS NULL AND "rackLocation" IS DISTINCT FROM :code'),
                 {"code": code, "t": tenant_id, "l": location_id})


def count_uses(conn, tenant_id: str, table: str, column: str, location_id, soft: bool = True):
    live = ' AND "deletedAt" IS NULL' if soft else ""
    return scalar(conn, f'SELECT count(*) FROM {table} WHERE "tenantId" = :t'
                        f' AND "{column}" = :l{live}', t=tenant_id, l=location_id)


def soft_delete_location(conn, tenant_id: str, location_id) -> None:
    soft_delete(conn, TABLE, tenant_id, location_id)


def patch_medicine(conn, medicine: dict, patch: dict) -> None:
    sets = ", ".join(f'"{k}" = :{k}' for k in patch)
    conn.execute(text(f'UPDATE pharmacy_medicines SET {sets}, "updatedAt" = now()'
                      ' WHERE id = :id AND "tenantId" = :t'),
                 {**patch, "id": medicine["id"], "t": medicine["tenantId"]})


def placements(conn, tenant_id: str, branch_id, medicine_id) -> list:
    return fetch_all(conn, f'SELECT * FROM {PLACEMENTS} WHERE "tenantId" = :t AND "branchId" = :b'
                           ' AND "medicineId" = :m ORDER BY "createdAt"',
                     t=tenant_id, b=branch_id, m=medicine_id)


def delete_placement(conn, tenant_id: str, placement_id) -> None:
    conn.execute(text(f'DELETE FROM {PLACEMENTS} WHERE id = :id AND "tenantId" = :t'),
                 {"id": placement_id, "t": tenant_id})


def clear_primary(conn, tenant_id: str, branch_id, medicine_id) -> None:
    conn.execute(text(f'UPDATE {PLACEMENTS} SET "isPrimary" = false, "updatedAt" = now()'
                      ' WHERE "tenantId" = :t AND "branchId" = :b AND "medicineId" = :m'
                      ' AND "isPrimary"'), {"t": tenant_id, "b": branch_id, "m": medicine_id})


def set_primary(conn, tenant_id: str, placement_id) -> None:
    conn.execute(text(f'UPDATE {PLACEMENTS} SET "isPrimary" = true,'
                      ' "updatedAt" = now() WHERE id = :id AND "tenantId" = :t'),
                 {"id": placement_id, "t": tenant_id})


def insert_placement(conn, values: dict) -> dict:
    return insert(conn, PLACEMENTS, values)


def other_branch_primary(conn, tenant_id: str, medicine_id, branch_id):
    return fetch_one(
        conn, f'SELECT "storageLocationId" AS l FROM {PLACEMENTS} WHERE "tenantId" = :t'
              ' AND "medicineId" = :m AND "isPrimary" AND "branchId" <> :b'
              ' ORDER BY "updatedAt" DESC LIMIT 1', t=tenant_id, m=medicine_id, b=branch_id)

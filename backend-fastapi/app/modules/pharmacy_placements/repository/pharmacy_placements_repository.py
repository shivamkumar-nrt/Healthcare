"""All SQL for medicine shelf placements. Receives an open connection."""

from app.core.pharmacy_common import fetch_all
from app.modules.pharmacy_placements.entity.pharmacy_placements_entity import LOCATIONS, PLACEMENTS


def find_locations(conn, tenant: str, ids: list) -> list:
    return fetch_all(
        conn, f'SELECT * FROM {LOCATIONS} WHERE "tenantId" = :t AND "deletedAt" IS NULL'
              ' AND id = ANY(CAST(:ids AS uuid[]))', t=tenant, ids=ids)


def find_placements(conn, tenant: str, medicine_id: str, branch=None) -> list:
    where = ' AND "branchId" = :b' if branch else ""
    return fetch_all(conn, f'SELECT * FROM {PLACEMENTS} WHERE "tenantId" = :t AND'
                           f' "medicineId" = :m{where} ORDER BY "createdAt", id',
                     t=tenant, m=medicine_id, **({"b": branch} if branch else {}))

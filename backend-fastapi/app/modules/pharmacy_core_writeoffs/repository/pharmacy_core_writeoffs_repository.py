"""All SQL for write-offs and stock adjustments. Receives an open connection."""

from sqlalchemy.engine import Connection

from app.core.pharmacy_common import fetch_all, fetch_one
from app.modules.pharmacy_core_writeoffs.entity.pharmacy_core_writeoffs_entity import ADJUSTMENTS, WRITE_OFFS


def count_other_stock_managers(conn: Connection, tenant_id: str, user_id, feature: str,
                               action: str, branch: str) -> int:
    """Other active pharmacy-role users holding the permission, in the branch if one is given."""
    posted = (' AND EXISTS (SELECT 1 FROM user_branch_assignments a WHERE a."userId" = u.id'
              ' AND a."branchId"::text = :b AND a."deletedAt" IS NULL)') if branch else ""
    return fetch_one(
        conn, 'SELECT count(DISTINCT u.id) AS n FROM users u'
              ' JOIN roles r ON r.id = u."roleId" AND r."deletedAt" IS NULL'
              ' JOIN role_permissions rp ON rp."roleId" = r.id'
              ' JOIN permissions p ON p.id = rp."permissionId" AND p."deletedAt" IS NULL'
              ' WHERE u."tenantId" = :t AND u.id <> :u AND u."isActive" AND u."deletedAt" IS NULL'
              " AND u.\"userType\"::text = 'TENANT' AND r.scope::text = 'pharmacy'"
              ' AND p."user"::text = \'tenant\' AND p.feature = :f AND p.permission = :a' + posted,
        t=tenant_id, u=user_id, f=feature, a=action, b=branch)["n"]


def _branch_filter(where: list, params: dict, branch_id) -> None:
    """One raised at a godown belongs to no branch and shows in every branch."""
    if branch_id:
        where.append('("pharmacyId" IS NULL OR "pharmacyId" IN (SELECT id FROM pharmacy_locations'
                     ' WHERE "tenantId" = :t AND "branchId" = :branch AND "deletedAt" IS NULL))')
        params["branch"] = branch_id


def find_medicine(conn: Connection, tenant_id: str, medicine_id) -> dict | None:
    return fetch_one(conn, 'SELECT * FROM pharmacy_medicines WHERE id = :i AND "tenantId" = :t'
                           ' AND "deletedAt" IS NULL', i=medicine_id, t=tenant_id)


def profile_names(conn: Connection, ids: list) -> list[dict]:
    return fetch_all(conn, 'SELECT "userId", "firstName", "lastName" FROM user_profiles'
                           ' WHERE "userId" = ANY(CAST(:ids AS uuid[]))'
                           ' AND "deletedAt" IS NULL', ids=ids)


def user_emails(conn: Connection, ids: list) -> list[dict]:
    return fetch_all(conn, 'SELECT id, email FROM users WHERE id = ANY(CAST(:ids AS uuid[]))'
                           ' AND "deletedAt" IS NULL', ids=ids)


def list_adjustments(conn: Connection, tenant_id: str, branch_id, status) -> list[dict]:
    where, params = ['"tenantId" = :t', '"deletedAt" IS NULL'], {"t": tenant_id}
    _branch_filter(where, params, branch_id)
    if status:
        where.append("status = :status")
        params["status"] = status
    return fetch_all(conn, f"SELECT * FROM {ADJUSTMENTS} WHERE {' AND '.join(where)}"
                           ' ORDER BY "requestedAt" DESC LIMIT 500', **params)


def list_write_offs(conn: Connection, tenant_id: str, query: dict) -> list[dict]:
    where, params = ['"tenantId" = :t', '"deletedAt" IS NULL'], {"t": tenant_id}
    _branch_filter(where, params, query.get("branchId"))
    if query.get("status"):
        where.append("status = :status")
        params["status"] = query["status"]
    for key, sign in (("dateFrom", ">="), ("dateTo", "<=")):
        if query.get(key):
            where.append(f'"requestedAt" {sign} :{key}')
            params[key] = query[key]
    return fetch_all(conn, f"SELECT * FROM {WRITE_OFFS} WHERE {' AND '.join(where)}"
                           ' ORDER BY "requestedAt" DESC', **params)


def stock_balances_of_batch(conn: Connection, tenant_id: str, batch_id) -> list[dict]:
    return fetch_all(conn, 'SELECT * FROM pharmacy_stock_balances WHERE "tenantId" = :t'
                           ' AND "batchId" = :b AND "deletedAt" IS NULL',
                     t=tenant_id, b=batch_id)


def pharmacy_warehouse(conn: Connection, tenant_id: str, pharmacy_id) -> dict | None:
    return fetch_one(conn, 'SELECT "warehouseId" FROM pharmacy_locations WHERE id = :i'
                           ' AND "tenantId" = :t', i=pharmacy_id, t=tenant_id)

"""All SQL for batch corrections. Receives an open connection; owns no transactions."""

from app.core.pharmacy_common import fetch_all, scalar
from app.modules.pharmacy_core_corrections.entity.pharmacy_core_corrections_entity import BATCHES, CORRECTIONS


def expired_active_batches(conn, tenant_id: str, today: str) -> list[dict]:
    return fetch_all(conn, f'SELECT * FROM {BATCHES} WHERE "tenantId" = :t'
                           ' AND status::text = \'Active\' AND "expiryDate" <= :d'
                           ' AND "deletedAt" IS NULL FOR UPDATE', t=tenant_id, d=today)


def count_other_batch_managers(conn, tenant_id: str, user_id, branch: str) -> int:
    """Other active pharmacy users who may change batches, in the branch if one is given."""
    in_branch = (' AND EXISTS (SELECT 1 FROM user_branch_assignments a WHERE a."userId" = u.id'
                 ' AND a."branchId" = :b AND a."deletedAt" IS NULL)') if branch else ""
    return scalar(
        conn,
        'SELECT count(DISTINCT u.id) FROM users u'
        ' JOIN roles r ON r.id = u."roleId" AND r."deletedAt" IS NULL'
        ' JOIN role_permissions rp ON rp."roleId" = r.id'
        ' JOIN permissions p ON p.id = rp."permissionId" AND p."deletedAt" IS NULL'
        ' WHERE u."tenantId" = :t AND u.id <> :me AND u."isActive" AND u."deletedAt" IS NULL'
        ' AND u."userType"::text = \'TENANT\' AND r.scope::text = \'pharmacy\''
        ' AND p."user"::text = \'tenant\' AND p.feature::text = \'pharmacy.batches\''
        f" AND p.permission::text = 'update'{in_branch}",
        t=tenant_id, me=user_id, **({"b": branch} if branch else {}))


def list_corrections(conn, tenant_id: str, query: dict) -> list[dict]:
    where, params = ['"tenantId" = :t', '"deletedAt" IS NULL'], {"t": tenant_id}
    for key in ("status", "batchId", "medicineId"):
        if query.get(key):
            where.append(f'"{key}"{"::text" if key == "status" else ""} = :{key}')
            params[key] = query[key]
    return fetch_all(conn, f'SELECT * FROM {CORRECTIONS} WHERE {" AND ".join(where)}'
                           ' ORDER BY "requestedAt" DESC LIMIT 500', **params)


def count_pending_for_batch(conn, tenant_id: str, batch_id) -> int:
    return scalar(conn, f'SELECT count(*) FROM {CORRECTIONS} WHERE "tenantId" = :t'
                        ' AND "batchId" = :b AND status::text = \'Pending\''
                        ' AND "deletedAt" IS NULL', t=tenant_id, b=batch_id)

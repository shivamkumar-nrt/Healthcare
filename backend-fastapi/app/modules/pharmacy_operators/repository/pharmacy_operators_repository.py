"""All SQL for pharmacy operators and the pharmacy setting. Receives an open connection."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.core.pharmacy_roles import PHARMACY_ADMIN_ROLE_NAME
from app.core.tenants import OPERATOR_TYPE
from app.modules.pharmacy_operators.entity.pharmacy_operators_entity import CATALOGUE_COLUMNS, LIVE_OPERATORS


def insert(conn: Connection, table: str, values: dict) -> str:
    names = ", ".join(f'"{key}"' for key in values)
    return str(conn.execute(
        text(f"INSERT INTO {table} ({names}) VALUES ({', '.join(':' + k for k in values)})"
             " RETURNING id"), values,
    ).scalar_one())


def find_tenant(conn: Connection, tenant_id: str):
    return conn.execute(
        text('SELECT * FROM tenants WHERE id = :id AND "deletedAt" IS NULL'), {"id": tenant_id}
    ).mappings().first()


def host_branches(conn: Connection, host_id: str) -> list:
    return conn.execute(
        text('SELECT * FROM branches WHERE "tenantId" = :tenant AND "deletedAt" IS NULL'),
        {"tenant": host_id},
    ).mappings().all()


def operator_branch_links(conn: Connection, host_id: str) -> list:
    """(operator tenant id, host branch id it serves) for every live operator branch."""
    return conn.execute(
        text('SELECT b."tenantId", b."hostBranchId" FROM branches b JOIN tenants t'
             ' ON t.id = b."tenantId" WHERE t."hostTenantId" = :host AND t.type = :type'
             ' AND t."deletedAt" IS NULL AND b."deletedAt" IS NULL'),
        {"host": host_id, "type": OPERATOR_TYPE},
    ).all()


def primary_branch(conn: Connection, tenant_id: str):
    return conn.execute(
        text('SELECT "hostBranchId" FROM branches WHERE "tenantId" = :tenant AND "isPrimary" = true'
             ' AND "deletedAt" IS NULL LIMIT 1'), {"tenant": tenant_id}).mappings().first()


def staff_count(conn: Connection, tenant_id: str) -> int:
    return conn.execute(
        text('SELECT count(*) FROM users WHERE "tenantId" = :tenant AND "deletedAt" IS NULL'),
        {"tenant": tenant_id}).scalar_one()


def pharmacy_admin(conn: Connection, tenant_id: str):
    return conn.execute(
        text('SELECT u.email, p."firstName", p."lastName", p."phoneNumber" FROM users u'
             ' JOIN roles r ON r.id = u."roleId" AND r."deletedAt" IS NULL'
             ' LEFT JOIN user_profiles p ON p."userId" = u.id AND p."deletedAt" IS NULL'
             ' WHERE u."tenantId" = :tenant AND r.name = :role AND u."deletedAt" IS NULL'
             ' ORDER BY u."createdAt" LIMIT 1'),
        {"tenant": tenant_id, "role": PHARMACY_ADMIN_ROLE_NAME}).mappings().first()


def branch_name(conn: Connection, branch_id: str):
    return conn.execute(
        text('SELECT id, name FROM branches WHERE id = :id AND "deletedAt" IS NULL'),
        {"id": branch_id}).mappings().first()


def find_operator(conn: Connection, host_id: str, operator_id: str):
    return conn.execute(text(LIVE_OPERATORS + " AND id = :id"),
                        {"host": host_id, "type": OPERATOR_TYPE, "id": operator_id}
                        ).mappings().first()


def list_operators(conn: Connection, host_id: str) -> list:
    return conn.execute(text(LIVE_OPERATORS + ' ORDER BY "createdAt" DESC'),
                        {"host": host_id, "type": OPERATOR_TYPE}).mappings().all()


def live_operators(conn: Connection, host_id: str):
    return conn.execute(
        text(LIVE_OPERATORS), {"host": host_id, "type": OPERATOR_TYPE}).mappings()


def email_taken(conn: Connection, email: str, host_id: str) -> bool:
    return bool(conn.execute(
        text('SELECT 1 FROM users WHERE email = :email AND "deletedAt" IS NULL AND ('
             " \"userType\" = 'ADMIN' OR (\"userType\" = 'TENANT' AND \"tenantId\" IN"
             ' (SELECT id FROM tenants WHERE id = :host OR "hostTenantId" = :host))) LIMIT 1'),
        {"email": email, "host": host_id},
    ).first())


def slug_exists(conn: Connection, slug: str) -> bool:
    return bool(conn.execute(text("SELECT 1 FROM tenants WHERE slug = :slug"),
                             {"slug": slug}).first())


def find_active_branch(conn: Connection, branch_id: str, tenant_id: str):
    return conn.execute(
        text('SELECT * FROM branches WHERE id = :id AND "tenantId" = :tenant'
             ' AND "isActive" = true AND "deletedAt" IS NULL'),
        {"id": branch_id, "tenant": tenant_id}).mappings().first()


def tenant_permissions(conn: Connection) -> list:
    return conn.execute(
        text('SELECT id, slug FROM permissions WHERE "user" = \'tenant\' AND "deletedAt" IS NULL')
    ).all()


def insert_role_permission(conn: Connection, role_id: str, permission_id: str) -> None:
    conn.execute(
        text('INSERT INTO role_permissions ("roleId", "permissionId")'
             " VALUES (:role, :permission)"),
        {"role": role_id, "permission": permission_id})


def copy_catalogue(conn: Connection, host_id: str, operator_id: str) -> None:
    columns = ", ".join(f'"{column}"' for column in CATALOGUE_COLUMNS)
    ids = {"host": host_id, "operator": operator_id}
    conn.execute(
        text(f'INSERT INTO pharmacy_medicines ("tenantId", {columns}, mrp, "purchasePrice",'
             f' "sellingPrice") SELECT CAST(:operator AS uuid), {columns}, 0, 0, 0'
             ' FROM pharmacy_medicines WHERE "tenantId" = :host AND "deletedAt" IS NULL'
             ' AND "isActive" = true'), ids)
    conn.execute(
        text('INSERT INTO pharmacy_code_counters ("tenantId", scope, "branchId",'
             ' "financialYear", "lastNumber") SELECT CAST(:operator AS uuid), scope, NULL, NULL,'
             ' "lastNumber" FROM pharmacy_code_counters WHERE "tenantId" = :host'
             " AND scope = 'MED' AND \"branchId\" IS NULL AND \"financialYear\" IS NULL"), ids)


def member_ids(conn: Connection, tenant_id: str) -> list:
    return conn.execute(
        text('SELECT id FROM users WHERE "tenantId" = :tenant AND "deletedAt" IS NULL'),
        {"tenant": tenant_id}).scalars().all()


def revoke_member_sessions(conn: Connection, actor_id: str, member_id: str) -> int:
    return conn.execute(
        text('UPDATE user_sessions SET "revokedAt" = now(), "revokedByUserId" = :actor,'
             ' "revokeReason" = \'admin_revoked\', "updatedAt" = now()'
             ' WHERE "userId" = :user AND "revokedAt" IS NULL'),
        {"actor": actor_id, "user": member_id}).rowcount


def update_status(conn: Connection, operator_id: str, status: str, at) -> None:
    conn.execute(
        text('UPDATE tenants SET status = :status, "suspendedAt" = :at, "updatedAt" = now()'
             " WHERE id = :id"),
        {"status": status, "id": operator_id, "at": at})


def active_host_branches(conn: Connection, host_id: str) -> list:
    return conn.execute(
        text('SELECT * FROM branches WHERE "tenantId" = :tenant AND "isActive" = true'
             ' AND "deletedAt" IS NULL ORDER BY "isPrimary" DESC, name ASC'),
        {"tenant": host_id}).mappings().all()


def multiple_pharmacies_enabled(conn: Connection, host_id: str):
    return conn.execute(
        text('SELECT "enableMultiplePharmacies" FROM pharmacy_pos_settings'
             ' WHERE "tenantId" = :tenant AND "deletedAt" IS NULL LIMIT 1'),
        {"tenant": host_id}).scalar()


def update_tenant_pharmacy(conn: Connection, host_id: str, mode, operator) -> None:
    conn.execute(
        text('UPDATE tenants SET "pharmacyMode" = :mode, "pharmacyOperatorId" = :operator,'
             ' "updatedAt" = now() WHERE id = :id'),
        {"mode": mode, "operator": operator, "id": host_id})


def update_branch_pharmacy(conn: Connection, host_id: str, branch_id: str, mode, operator) -> None:
    conn.execute(
        text('UPDATE branches SET "pharmacyMode" = :mode, "pharmacyOperatorId" = :operator,'
             ' "updatedAt" = now() WHERE id = :id AND "tenantId" = :tenant'),
        {"mode": mode, "id": branch_id, "tenant": host_id, "operator": operator})

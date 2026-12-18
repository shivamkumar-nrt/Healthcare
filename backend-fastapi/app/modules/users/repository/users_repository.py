"""All SQL for staff accounts. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import paginate
from app.modules.users.entity.users_entity import LIST_SELECT, LIST_SOURCE, PAGINATION

# Accounts


def find_account(conn: Connection, user_id: str, tenant_id: str):
    return conn.execute(
        text(
            'SELECT u.id, u.email, u."userType"::text AS "userType", u."tenantId", u."roleId",'
            ' u."isActive", u."isTenantOwner", u."createdAt", u."updatedAt", u."lastLoginAt",'
            ' u.password, u."passwordChangedAt", r.id AS "roleRef", r.name AS "roleName",'
            ' r.scope::text AS "roleScope", r."isPrimary" AS "rolePrimary" FROM users u'
            ' LEFT JOIN roles r ON r.id = u."roleId" AND r."deletedAt" IS NULL'
            ' WHERE u.id = :id AND u."tenantId" = :t AND u."deletedAt" IS NULL'
        ), {"id": user_id, "t": tenant_id},
    ).mappings().first()


def find_profile(conn: Connection, user_id: str):
    return conn.execute(
        text(
            'SELECT p.*, d.name AS "departmentName", b.name AS "branchName" FROM user_profiles p'
            ' LEFT JOIN departments d ON d.id = p."departmentId" AND d."deletedAt" IS NULL'
            ' LEFT JOIN branches b ON b.id = p."branchId" AND b."deletedAt" IS NULL'
            ' WHERE p."userId" = :id AND p."deletedAt" IS NULL'
        ), {"id": user_id},
    ).mappings().first()


def list_assignments(conn: Connection, user_id: str, tenant_id: str):
    return conn.execute(
        text(
            'SELECT a."branchId", a."isPrimary", b.id, b.name FROM user_branch_assignments a'
            ' LEFT JOIN branches b ON b.id = a."branchId" AND b."deletedAt" IS NULL'
            ' WHERE a."tenantId" = :t AND a."userId" = :id AND a."deletedAt" IS NULL'
        ), {"id": user_id, "t": tenant_id},
    )


def paginate_users(conn: Connection, query: dict, where: list, params: dict):
    return paginate(
        conn, query, PAGINATION, select=LIST_SELECT, source=LIST_SOURCE,
        where=where, params=params)


def insert_user(conn: Connection, params: dict):
    return conn.execute(
        text('INSERT INTO users (email, password, "roleId", "tenantId", "userType",'
             ' "isActive") VALUES (:email, :password, :role, :t, :type, :active)'
             " RETURNING id"),
        params,
    ).scalar_one()


def insert_blank_profile(conn: Connection, user_id: str) -> dict:
    return dict(conn.execute(
        text('INSERT INTO user_profiles ("userId", "firstName", "lastName")'
             " VALUES (:u, '', '') RETURNING *"), {"u": user_id},
    ).mappings().one())


def soft_delete_user(conn: Connection, user_id: str, tenant_id: str) -> None:
    conn.execute(
        text('UPDATE users SET "deletedAt" = now(), "updatedAt" = now()'
             ' WHERE id = :id AND "tenantId" = :t'), {"id": user_id, "t": tenant_id})


# Roles, departments, branches

def actor_role_name(conn: Connection, user_id: str, tenant_id: str):
    return conn.execute(
        text('SELECT r.name FROM users u JOIN roles r ON r.id = u."roleId"'
             ' AND r."deletedAt" IS NULL WHERE u.id = :id AND u."tenantId" = :t'
             ' AND u."deletedAt" IS NULL'), {"id": user_id, "t": tenant_id},
    ).scalar()


def holds_pharmacy_admin_grant(conn: Connection, user_id: str) -> bool:
    return bool(conn.execute(
        text('SELECT 1 FROM users u JOIN role_permissions rp ON rp."roleId" = u."roleId"'
             ' JOIN permissions p ON p.id = rp."permissionId" AND p."deletedAt" IS NULL'
             " WHERE u.id = :id AND p.slug = 'tenant:pharmacy.admin:manage'"),
        {"id": user_id},
    ).first())


def find_role(conn: Connection, role_id: str, tenant_id: str):
    return conn.execute(
        text('SELECT name, "isPrimary", scope::text AS scope FROM roles WHERE id = :id'
             ' AND "tenantId" = :t AND "deletedAt" IS NULL'),
        {"id": role_id, "t": tenant_id},
    ).first()


def list_roles(conn: Connection, tenant_id: str) -> list:
    return conn.execute(
        text('SELECT id, name, description, "isPrimary", scope::text AS scope FROM roles'
             ' WHERE "tenantId" = :t AND "deletedAt" IS NULL'
             ' ORDER BY "isPrimary" DESC, name ASC'), {"t": tenant_id},
    ).mappings().all()


def find_department(conn: Connection, department_id, tenant_id: str):
    return conn.execute(
        text('SELECT id, name, "isActive" FROM departments WHERE id = :id AND "tenantId" = :t'
             ' AND "deletedAt" IS NULL'), {"id": department_id, "t": tenant_id},
    ).mappings().first()


def list_departments(conn: Connection, tenant_id: str):
    return conn.execute(
        text('SELECT id, name, code, type::text AS type FROM departments WHERE "tenantId" = :t'
             ' AND "isActive" AND "deletedAt" IS NULL ORDER BY name ASC'),
        {"t": tenant_id},
    ).mappings()


def list_branches(conn: Connection, tenant_id: str, branch_ids, tenant_wide: bool):
    return conn.execute(
        text('SELECT id, name, code, "isPrimary" FROM branches WHERE "tenantId" = :t'
             ' AND "isActive" AND "deletedAt" IS NULL'
             + ("" if tenant_wide else " AND CAST(id AS text) = ANY(:ids)")
             + ' ORDER BY "isPrimary" DESC, name ASC'),
        {"t": tenant_id, "ids": branch_ids},
    ).mappings()


# Branch postings

def delete_assignments(conn: Connection, tenant_id: str, user_id: str) -> None:
    conn.execute(
        text('DELETE FROM user_branch_assignments WHERE "tenantId" = :t AND "userId" = :u'),
        {"t": tenant_id, "u": user_id})


def mirror_primary_branch(conn: Connection, tenant_id: str, user_id: str, branch_id) -> None:
    conn.execute(
        text('UPDATE user_profiles SET "branchId" = :b, "updatedAt" = now()'
             ' WHERE "userId" = :u'),
        {"t": tenant_id, "u": user_id, "b": branch_id})


def count_active_branches(conn: Connection, tenant_id: str, branch_ids: list) -> int:
    return conn.execute(
        text('SELECT count(*) FROM branches WHERE "tenantId" = :t AND CAST(id AS text) = ANY(:ids)'
             ' AND "isActive" AND "deletedAt" IS NULL'),
        {"t": tenant_id, "ids": branch_ids},
    ).scalar_one()


def insert_assignment(conn: Connection, tenant_id: str, user_id: str, branch_id,
                      primary: bool) -> None:
    conn.execute(
        text('INSERT INTO user_branch_assignments ("tenantId", "userId", "branchId",'
             ' "isPrimary") VALUES (:t, :u, :b, :p)'),
        {"t": tenant_id, "u": user_id, "b": branch_id, "p": primary},
    )


# Notices

def mark_notice_unread(conn: Connection, tenant_id: str, entity_type: str, member_id: str) -> None:
    """Raising a notice again marks it unread."""
    conn.execute(
        text('UPDATE notifications SET "readAt" = NULL, "updatedAt" = now()'
             ' WHERE "tenantId" = :t AND "entityType" = :type AND "entityId" = :id'
             ' AND "userId" = :id AND "readAt" IS NOT NULL AND "deletedAt" IS NULL'),
        {"t": tenant_id, "type": entity_type, "id": member_id},
    )

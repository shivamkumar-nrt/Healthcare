"""All SQL for invited staff members. Receives an open connection; owns no transactions."""

from sqlalchemy import bindparam, text
from sqlalchemy.engine import Connection


def find_department(conn: Connection, tenant_id: str, department_id):
    return conn.execute(
        text('SELECT id, name, "isActive" FROM departments WHERE id = :id'
             ' AND "tenantId" = :tenant AND "deletedAt" IS NULL'),
        {"id": department_id, "tenant": tenant_id},
    ).mappings().first()


def find_actor_role(conn: Connection, actor_id: str, tenant_id: str):
    return conn.execute(
        text('SELECT r.id, r.name FROM users u JOIN roles r ON r.id = u."roleId"'
             ' AND r."deletedAt" IS NULL WHERE u.id = :id AND u."tenantId" = :tenant'
             ' AND u."deletedAt" IS NULL'), {"id": actor_id, "tenant": tenant_id},
    ).first()


def find_role(conn: Connection, tenant_id: str, role_id: str):
    return conn.execute(
        text('SELECT id, name, "isPrimary" FROM roles WHERE id = :id AND "tenantId" = :tenant'
             ' AND "deletedAt" IS NULL'), {"id": role_id, "tenant": tenant_id},
    ).mappings().first()


def role_has_operators_permission(conn: Connection, role_id):
    return conn.execute(
        text('SELECT 1 FROM role_permissions rp JOIN permissions p ON p.id ='
             ' rp."permissionId" AND p."deletedAt" IS NULL WHERE rp."roleId" = :role'
             " AND p.slug = 'tenant:pharmacy.operators:manage'"),
        {"role": role_id}).first()


def clear_branch_assignments(conn: Connection, tenant_id: str, user_id: str) -> None:
    conn.execute(
        text('DELETE FROM user_branch_assignments WHERE "tenantId" = :tenant AND "userId" = :user'),
        {"tenant": tenant_id, "user": user_id})


def set_primary_branch(conn: Connection, user_id: str, branch_id) -> None:
    conn.execute(
        text('UPDATE user_profiles SET "branchId" = :branch, "updatedAt" = now()'
             ' WHERE "userId" = :user'), {"branch": branch_id, "user": user_id})


def count_active_branches(conn: Connection, tenant_id: str, ids: list) -> int:
    return conn.execute(
        text('SELECT count(*) FROM branches WHERE id IN :ids AND "tenantId" = :tenant'
             ' AND "isActive" = true AND "deletedAt" IS NULL').bindparams(
                 bindparam("ids", expanding=True)), {"ids": ids, "tenant": tenant_id},
    ).scalar_one()


def insert_branch_assignment(conn: Connection, tenant_id: str, user_id: str, branch_id,
                             primary: bool) -> None:
    conn.execute(
        text('INSERT INTO user_branch_assignments ("tenantId", "userId", "branchId",'
             ' "isPrimary") VALUES (:tenant, :user, :branch, :primary)'),
        {"tenant": tenant_id, "user": user_id, "branch": branch_id, "primary": primary})


def insert_profile(conn: Connection, fields: dict) -> None:
    names = ", ".join(f'"{key}"' for key in fields)
    conn.execute(text(f"INSERT INTO user_profiles ({names}) VALUES"
                      f" ({', '.join(f':{key}' for key in fields)})"), fields)


def update_profile(conn: Connection, profile_id, changed: dict) -> None:
    sets = ", ".join(f'"{key}" = :{key}' for key in changed)
    conn.execute(text(f'UPDATE user_profiles SET {sets}, "updatedAt" = now() WHERE id = :_id'),
                 {**changed, "_id": profile_id})


def insert_user(conn: Connection, email: str, password: str, role_id, tenant_id: str,
                user_type: str):
    return conn.execute(
        text('INSERT INTO users (email, password, "roleId", "tenantId", "userType",'
             ' "isActive") VALUES (:email, :password, :role, :tenant, :type, false)'
             " RETURNING id"),
        {"email": email, "password": password, "role": role_id, "tenant": tenant_id,
         "type": user_type},
    ).scalar_one()


def update_user(conn: Connection, user_id: str, changes: dict) -> None:
    sets = ", ".join(f'"{key}" = :{key}' for key in changes)
    conn.execute(text(f'UPDATE users SET {sets}, "updatedAt" = now() WHERE id = :_id'),
                 {**changes, "_id": user_id})


def find_reviewer(conn: Connection, user_id: str):
    return conn.execute(
        text('SELECT "firstName", "lastName" FROM user_profiles WHERE "userId" = :id'
             ' AND "deletedAt" IS NULL'), {"id": user_id}).first()


def activate_user(conn: Connection, user_id: str, tenant_id: str) -> None:
    conn.execute(text('UPDATE users SET "isActive" = true, "updatedAt" = now()'
                      ' WHERE id = :id AND "tenantId" = :tenant'),
                 {"id": user_id, "tenant": tenant_id})


def record_review(conn: Connection, user_id: str, status: str, outcome: str, note,
                  reviewer_name) -> None:
    conn.execute(
        text('UPDATE user_profiles SET "onboardingStatus" = :status,'
             ' "onboardingReviewOutcome" = :outcome, "onboardingReviewNote" = :note,'
             ' "onboardingReviewedAt" = now(), "onboardingReviewedByName" = :by,'
             ' "updatedAt" = now() WHERE "userId" = :id'),
        {"status": status, "outcome": outcome, "note": note, "by": reviewer_name,
         "id": user_id})

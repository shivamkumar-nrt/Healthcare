"""All SQL for role change requests. Receives an open connection; owns no transactions."""

from sqlalchemy import bindparam, text
from sqlalchemy.engine import Connection

from app.modules.role_change_requests.entity.role_change_requests_entity import SELECT


def find_member(conn: Connection, user_id: str, tenant_id: str):
    return conn.execute(
        text('SELECT u.id, u.email, u."roleId", u."isTenantOwner", p."firstName", p."lastName"'
             ' FROM users u LEFT JOIN user_profiles p ON p."userId" = u.id AND p."deletedAt" IS NULL'
             ' WHERE u.id = :id AND u."tenantId" = :tenant AND u."deletedAt" IS NULL'),
        {"id": user_id, "tenant": tenant_id},
    ).mappings().first()


def role_name_of_user(conn: Connection, user_id: str, tenant_id: str):
    return conn.execute(
        text('SELECT r.name FROM users u JOIN roles r ON r.id = u."roleId" AND r."deletedAt" IS NULL'
             ' WHERE u.id = :id AND u."tenantId" = :tenant AND u."deletedAt" IS NULL'),
        {"id": user_id, "tenant": tenant_id},
    ).scalar()


def find_request(conn: Connection, tenant_id: str, request_id: str):
    return conn.execute(text(SELECT + " AND q.id = :id"),
                        {"tenant": tenant_id, "id": request_id}).mappings().first()


def find_role(conn: Connection, tenant_id: str, role_id: str):
    return conn.execute(
        text('SELECT id, name, scope FROM roles WHERE id = :id AND "tenantId" = :tenant'
             ' AND "deletedAt" IS NULL'),
        {"id": role_id, "tenant": tenant_id},
    ).mappings().first()


def list_roles(conn: Connection, tenant_id: str) -> list:
    return conn.execute(
        text('SELECT id, name, scope FROM roles WHERE "tenantId" = :tenant'
             ' AND "deletedAt" IS NULL ORDER BY name ASC'), {"tenant": tenant_id},
    ).mappings().all()


def latest_for_user(conn: Connection, tenant_id: str, user_id: str):
    return conn.execute(
        text(SELECT + ' AND q."userId" = :user ORDER BY q."createdAt" DESC LIMIT 1'),
        {"tenant": tenant_id, "user": user_id},
    ).mappings().first()


def has_pending(conn: Connection, tenant_id: str, user_id: str) -> bool:
    return bool(conn.execute(
        text('SELECT 1 FROM role_change_requests WHERE "tenantId" = :tenant AND "userId" = :user'
             " AND status = 'Pending' AND \"deletedAt\" IS NULL LIMIT 1"),
        {"tenant": tenant_id, "user": user_id},
    ).first())


def insert_request(conn: Connection, tenant_id: str, user_id: str, current_role_id,
                   role_id: str, reason: str) -> str:
    return str(conn.execute(
        text('INSERT INTO role_change_requests ("tenantId", "userId", "currentRoleId",'
             ' "requestedRoleId", reason, status) VALUES (:tenant, :user, :current, :role,'
             " :reason, 'Pending') RETURNING id"),
        {"tenant": tenant_id, "user": user_id, "current": current_role_id,
         "role": role_id, "reason": reason},
    ).scalar_one())


def list_requests(conn: Connection, tenant_id: str, status: str | None) -> list:
    where, params = "", {"tenant": tenant_id}
    if status:
        where, params["status"] = " AND q.status = :status", status
    return conn.execute(
        text(SELECT + where + ' ORDER BY q."createdAt" DESC LIMIT 100'), params
    ).mappings().all()


def answer_request(conn: Connection, tenant_id: str, request_id: str, status: str,
                   reviewer_id: str, now, note) -> None:
    conn.execute(
        text('UPDATE role_change_requests SET status = :status, "reviewedById" = :reviewer,'
             ' "reviewedAt" = :now, "reviewNote" = :note, "updatedAt" = now() WHERE id = :id'
             ' AND "tenantId" = :tenant'),
        {"status": status, "reviewer": reviewer_id, "now": now, "note": note,
         "id": request_id, "tenant": tenant_id},
    )


def member_role_id(conn: Connection, user_id: str, tenant_id: str):
    return conn.execute(
        text('SELECT "roleId" FROM users WHERE id = :id AND "tenantId" = :tenant'
             ' AND "deletedAt" IS NULL'),
        {"id": user_id, "tenant": tenant_id},
    ).first()


def drop_branch_assignments(conn: Connection, tenant_id: str, user_id: str) -> None:
    conn.execute(text('DELETE FROM user_branch_assignments WHERE "tenantId" = :tenant'
                      ' AND "userId" = :user'), {"tenant": tenant_id, "user": user_id})


def point_profile_at_branch(conn: Connection, user_id: str, branch_id) -> None:
    conn.execute(text('UPDATE user_profiles SET "branchId" = :branch, "updatedAt" = now()'
                      ' WHERE "userId" = :user AND "branchId" IS DISTINCT FROM :branch'),
                 {"branch": branch_id, "user": user_id})


def count_available_branches(conn: Connection, tenant_id: str, branch_ids: list) -> int:
    return conn.execute(
        text('SELECT count(*) FROM branches WHERE id IN :ids AND "tenantId" = :tenant'
             ' AND "isActive" = true AND "deletedAt" IS NULL')
        .bindparams(bindparam("ids", expanding=True)), {"ids": branch_ids, "tenant": tenant_id},
    ).scalar_one()


def insert_branch_assignment(conn: Connection, tenant_id: str, user_id: str, branch_id: str,
                             primary: bool) -> None:
    conn.execute(
        text('INSERT INTO user_branch_assignments ("tenantId", "userId", "branchId",'
             ' "isPrimary") VALUES (:tenant, :user, :branch, :primary)'),
        {"tenant": tenant_id, "user": user_id, "branch": branch_id, "primary": primary},
    )


def set_user_role(conn: Connection, tenant_id: str, user_id: str, role_id: str) -> None:
    conn.execute(
        text('UPDATE users SET "roleId" = :role, "updatedAt" = now() WHERE id = :id'
             ' AND "tenantId" = :tenant'),
        {"role": role_id, "id": user_id, "tenant": tenant_id},
    )


def insert_blank_profile(conn: Connection, user_id: str) -> None:
    conn.execute(
        text('INSERT INTO user_profiles ("userId", "firstName", "lastName")'
             " VALUES (:id, '', '')"), {"id": user_id})


def revoke_user_sessions(conn: Connection, actor_id: str, user_id: str) -> int:
    return conn.execute(
        text('UPDATE user_sessions SET "revokedAt" = now(), "revokedByUserId" = :actor,'
             ' "revokeReason" = \'role_changed\', "updatedAt" = now()'
             ' WHERE "userId" = :user AND "revokedAt" IS NULL'),
        {"actor": actor_id, "user": user_id},
    ).rowcount

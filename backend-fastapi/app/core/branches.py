"""Which branches the caller may see or write. Mirrors BranchScopeService."""

import re
from dataclasses import dataclass

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.guards.auth import User, is_uuid
from app.common.filters.errors import bad_request, forbidden, not_found

# Director, plus the names it held before the rename.
TENANT_ADMIN_ROLES = {"director", "owner super admin", "tenant admin"}


@dataclass(frozen=True)
class Scope:
    tenant_wide: bool
    branch_ids: list[str]


def _role_name(conn: Connection, user: User) -> str | None:
    if user.role or user.type == "ADMIN":
        return user.role
    return conn.execute(
        text(
            'SELECT r.name FROM users u JOIN roles r ON r.id = u."roleId" AND r."deletedAt" IS NULL'
            ' WHERE u.id = :user AND u."tenantId" = :tenant AND u."deletedAt" IS NULL'
        ),
        {"user": user.id, "tenant": user.tenant_id},
    ).scalar()


def _ids(conn: Connection, sql: str, **params) -> list[str]:
    return [str(value) for value in conn.execute(text(sql), params).scalars() if value]


def resolve_scope(conn: Connection, user: User) -> Scope:
    if (_role_name(conn, user) or "").strip().lower() in TENANT_ADMIN_ROLES:
        return Scope(True, _ids(
            conn,
            'SELECT id FROM branches WHERE "tenantId" = :tenant AND "isActive" = true'
            ' AND "deletedAt" IS NULL ORDER BY "isPrimary" DESC, name ASC',
            tenant=user.tenant_id,
        ))
    assigned = _ids(
        conn,
        'SELECT "branchId" FROM user_branch_assignments WHERE "tenantId" = :tenant'
        ' AND "userId" = :user AND "deletedAt" IS NULL ORDER BY "isPrimary" DESC, "createdAt" ASC',
        tenant=user.tenant_id, user=user.id,
    )
    if not assigned:
        assigned = _ids(
            conn,
            'SELECT p."branchId" FROM user_profiles p JOIN users u ON u.id = p."userId"'
            ' WHERE p."userId" = :user AND u."tenantId" = :tenant AND p."deletedAt" IS NULL',
            tenant=user.tenant_id, user=user.id,
        )[:1]
    return Scope(False, assigned)


def assert_branch_allowed(conn: Connection, user: User, branch_id: str) -> None:
    if user.type != "PATIENT":
        scope = resolve_scope(conn, user)
        if not scope.tenant_wide:
            if branch_id not in scope.branch_ids:
                raise forbidden("Branch access denied")
            return
    found = conn.execute(
        text(
            'SELECT 1 FROM branches WHERE id = :id AND "tenantId" = :tenant'
            ' AND "isActive" = true AND "deletedAt" IS NULL'
        ),
        {"id": branch_id, "tenant": user.tenant_id},
    ).first()
    if not found:
        raise forbidden("Branch access denied")


def _requested(value) -> list[str]:
    ids = []
    for item in value if isinstance(value, list) else [value] if value else []:
        item = item.strip()
        if item.startswith("$in:"):
            ids += [part.strip() for part in item[4:].split(",")]
        else:
            ids.append(item[4:].strip() if item.startswith("$eq:") else item)
    ids = [i for i in ids if i]
    if not all(is_uuid(i) for i in ids):
        raise bad_request("Invalid branch filter")
    return list(dict.fromkeys(ids))


def allowed_branch_ids(conn: Connection, user: User, active_branch: str | None,
                       requested=None) -> list[str]:
    ids = _requested(requested)
    if ids:
        for branch_id in ids:
            assert_branch_allowed(conn, user, branch_id)
        return ids
    scope = resolve_scope(conn, user)
    active = re.sub(r"^\s+|\s+$", "", active_branch or "")
    if active and active in scope.branch_ids:
        return [active]
    return scope.branch_ids


def branch_filter_ids(conn: Connection, user: User, active_branch: str | None,
                      requested=None) -> list[str] | None:
    """resolveBranchFilterIds: None means no branch condition at all."""
    ids = _requested(requested)
    if ids:
        for branch_id in ids:
            assert_branch_allowed(conn, user, branch_id)
        return ids
    scope = resolve_scope(conn, user)
    active = (active_branch or "").strip()
    if active and active in scope.branch_ids:
        return [active]
    return None if scope.tenant_wide else scope.branch_ids


def resolve_branch_for_write(conn: Connection, user: User, branch_id: str | None) -> str:
    """The one check a branch-scoped write makes before it stores a branch."""
    branch_id = (branch_id or "").strip()
    if not branch_id:
        raise bad_request("Branch is required.")
    assert_branch_allowed(conn, user, branch_id)
    if not conn.execute(
        text('SELECT 1 FROM branches WHERE id = :id AND "tenantId" = :tenant'
             ' AND "deletedAt" IS NULL'),
        {"id": branch_id, "tenant": user.tenant_id},
    ).first():
        raise not_found("Branch not found")
    return branch_id

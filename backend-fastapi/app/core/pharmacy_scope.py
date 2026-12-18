"""Port of PharmacyBranchScopeInterceptor, run on GETs before the query is validated."""

from fastapi import Request
from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.guards.auth import User
from app.core.branches import assert_branch_allowed, resolve_scope
from app.common.filters.errors import forbidden
from app.core.query import query_object
from app.common.guards.auth import is_uuid

_COUNTER_KEYS = ("pharmacyId", "sourcePharmacyId", "destinationPharmacyId")


def _uuid(value) -> str | None:
    value = value.strip() if isinstance(value, str) else None
    return value if value and is_uuid(value) else None


def scoped_query(conn: Connection, request: Request, user: User, takes_branch: bool) -> dict:
    """The query object, with `branchId` defaulted where the route's DTO takes one."""
    query = query_object(request)
    if not user.tenant_id:
        return query
    ids = list(dict.fromkeys(i for i in (_uuid(query.get(k)) for k in _COUNTER_KEYS) if i))
    counters = [] if not ids else conn.execute(
        text('SELECT "branchId" FROM pharmacy_locations WHERE "tenantId" = :tenant'
             ' AND id = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL'),
        {"tenant": user.tenant_id, "ids": ids}).scalars().all()
    for branch in counters:
        assert_branch_allowed(conn, user, str(branch) if branch else None)
    named = _uuid(query.get("branchId"))
    if named:
        assert_branch_allowed(conn, user, named)
        return query
    if not takes_branch:
        return query
    if len(counters) == 1 and counters[0]:
        query["branchId"] = str(counters[0])
        return query
    scope = resolve_scope(conn, user)
    active = (request.headers.get("x-active-branch-id") or "").strip()
    if active and active in scope.branch_ids:
        query["branchId"] = active
    elif not scope.tenant_wide:
        if not scope.branch_ids:
            raise forbidden("You are not assigned to any branch. Ask an admin to add you to one.")
        query["branchId"] = scope.branch_ids[0]
    return query

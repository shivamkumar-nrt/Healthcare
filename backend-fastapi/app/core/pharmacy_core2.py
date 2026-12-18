"""Small pieces the pharmacy_core2_* packages share."""

from fastapi import Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.common.filters.errors import not_found
from app.common.guards.permission_guard import require_permission
from app.core.pharmacy_common import entity, fetch_all, has_permission
from app.core.pharmacy_values import round2

PREFIX = "/api/v1/pharmacy"


def allow(*slugs: str):
    """@RequirePermission with the `tenant:pharmacy.` prefix left off."""
    return require_permission(*(f"tenant:pharmacy.{s}" for s in slugs))


def read(request: Request, work):
    with request.app.state.engine.connect() as conn:
        return work(conn)


def write(request: Request, work):
    with request.app.state.engine.begin() as conn:
        return work(conn)


async def awrite(request: Request, work):
    return await run_in_threadpool(write, request, work)


def may_costs(conn, user: User) -> bool:
    return has_permission(conn, user, "tenant:pharmacy.costs:read")


def js(value) -> str:
    """A number as a template literal writes it."""
    n = float(value or 0)
    return str(int(n)) if n.is_integer() else repr(n)


def entities(rows) -> list:
    return [entity(r) for r in rows]


def user_names(conn, ids) -> dict:
    """loadUserNames: the profile's name, else the sign-in email."""
    wanted = list({str(i) for i in ids if i})
    if not wanted:
        return {}
    out = {}
    for r in fetch_all(conn, 'SELECT "userId", "firstName", "lastName" FROM user_profiles'
                             ' WHERE "userId" = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL',
                       ids=wanted):
        name = " ".join(p for p in (r["firstName"], r["lastName"]) if p).strip()
        if name:
            out[str(r["userId"])] = name
    unnamed = [i for i in wanted if i not in out]
    if unnamed:
        for r in fetch_all(conn, 'SELECT id, email FROM users WHERE id = ANY(CAST(:ids AS uuid[]))'
                                 ' AND "deletedAt" IS NULL', ids=unnamed):
            if r["email"]:
                out[str(r["id"])] = r["email"]
    return out


def require(row, message: str):
    if not row:
        raise not_found(message)
    return row


def total(rows, key) -> float:
    return round2(sum(float(r[key] or 0) for r in rows))

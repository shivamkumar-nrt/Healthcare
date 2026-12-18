"""Server-side sessions behind staff and admin tokens. Port of UserSessionService,
shared by the auth and users modules."""

import logging
import re
from datetime import timedelta

from sqlalchemy import text
from sqlalchemy.engine import Connection, Engine

from app.core import audit
from app.common.guards.auth import is_uuid
from app.core.clock import iso, now_utc
from app.common.pipes.pagination import Config, paginate

logger = logging.getLogger("klinivate")

ACCESS_TOKEN_TTL_SECONDS = 24 * 60 * 60

_PAGINATION = Config(
    columns={
        "createdAt": 's."createdAt"', "lastSeenAt": 's."lastSeenAt"',
        "expiresAt": 's."expiresAt"', "updatedAt": 's."updatedAt"',
        "tenantId": 's."tenantId"',
    },
    sortable=("createdAt", "lastSeenAt", "expiresAt", "updatedAt"),
    searchable=(),
    default_sort=(("createdAt", "DESC"),),
    filterable={"tenantId": ("$eq",)},
)


def _trimmed(value: str | None, length: int) -> str | None:
    value = (value or "").strip()
    return value[:length] if value else None


def create_session(engine: Engine, user, ip, user_agent) -> str:
    now = now_utc()
    with engine.begin() as conn:
        return str(conn.execute(
            text(
                'INSERT INTO user_sessions ("userId", "tenantId", "userType", "expiresAt",'
                ' "lastSeenAt", "ipAddress", "userAgent") VALUES (:user, :tenant, :type,'
                " :expires, :now, :ip, :agent) RETURNING id"
            ),
            {
                "user": str(user["id"]),
                "tenant": None if user["tenantId"] is None else str(user["tenantId"]),
                "type": user["userType"],
                "expires": now + timedelta(seconds=ACCESS_TOKEN_TTL_SECONDS),
                "now": now,
                "ip": _trimmed(ip, 64),
                "agent": _trimmed(user_agent, 300),
            },
        ).scalar_one())


def _log_revocation(conn, context, actor, entity_id, target, scope, reason, count, kept) -> None:
    audit.record(
        conn, context, tenant_id=actor["tenantId"], actor_id=actor["id"],
        actor_type=actor["userType"], action="STATUS_CHANGE", entity_type="user_session",
        entity_id=entity_id,
        new={"revoked": True, "scope": scope, "targetUserId": str(target), "reason": reason,
             "revokedCount": count, "keptSessionId": kept},
    )


_REVOKE = (
    'UPDATE user_sessions SET "revokedAt" = :now, "revokedByUserId" = :by,'
    ' "revokeReason" = :reason, "updatedAt" = now()'
    ' WHERE "userId" = :user AND "revokedAt" IS NULL'
)


def revoke_session(conn: Connection, *, session_id, owner_id, reason: str, actor,
                   context=None, write_audit: bool = True) -> int:
    """`actor` is a users row (id, tenantId, userType). The owner is pinned in the UPDATE."""
    if not is_uuid(session_id):
        return 0
    count = conn.execute(
        text(_REVOKE + " AND id = :id"),
        {"now": now_utc(), "by": str(actor["id"]), "reason": reason, "user": str(owner_id),
         "id": session_id},
    ).rowcount
    if count and write_audit:
        _log_revocation(conn, context, actor, session_id, owner_id, "single", reason, count, None)
    return count


def revoke_all(conn: Connection, *, user_id, reason: str, actor, context=None,
               except_id=None) -> int:
    kept = except_id if except_id and is_uuid(except_id) else None
    count = conn.execute(
        text(_REVOKE + (" AND id <> :keep" if kept else "")),
        {"now": now_utc(), "by": str(actor["id"]), "reason": reason, "user": str(user_id),
         "keep": kept},
    ).rowcount
    if count:
        _log_revocation(conn, context, actor, user_id, user_id,
                        "all_except_current" if kept else "all", reason, count, kept)
    return count


def describe_user_agent(user_agent: str | None) -> str:
    agent = (user_agent or "").strip()
    if not agent:
        return "Unknown device"

    def first(table, default):
        return next((name for name, pattern, *flags in table
                     if re.search(pattern, agent, *flags)), default)

    browser = first((
        ("Edge", r"Edg(e|A|iOS)?/"), ("Opera", r"OPR/|Opera"), ("Firefox", r"Firefox/|FxiOS/"),
        ("Chrome", r"Chrome/|CriOS/"), ("Safari", r"Safari/"),
        ("API client", r"PostmanRuntime|curl|axios|node-fetch|undici", re.IGNORECASE),
    ), "Browser")
    system = first((
        ("iPhone", r"iPhone"), ("iPad", r"iPad"), ("Android", r"Android"),
        ("Windows", r"Windows"), ("macOS", r"Mac OS X|Macintosh"), ("ChromeOS", r"CrOS"),
        ("Linux", r"Linux"),
    ), None)
    return f"{browser} on {system}" if system else browser


def list_active(engine: Engine, query: dict, user_id, current_id, tenant_id=False):
    """(rows, meta, links). `tenant_id` False leaves the clinic unpinned."""
    where = ['s."userId" = :user', 's."revokedAt" IS NULL', 's."expiresAt" > :now']
    params = {"user": str(user_id), "now": now_utc()}
    if tenant_id is None:
        where.append('s."tenantId" IS NULL')
    elif tenant_id is not False:
        where.append('s."tenantId" = :tenant')
        params["tenant"] = str(tenant_id)
    with engine.connect() as conn:
        rows, meta, links = paginate(
            conn, query, _PAGINATION, select="s.*", source="user_sessions s",
            where=where, params=params,
        )
    data = [
        {
            "id": str(row["id"]),
            "createdAt": iso(row["createdAt"]),
            "lastSeenAt": iso(row["lastSeenAt"]),
            "expiresAt": iso(row["expiresAt"]),
            "ipAddress": row["ipAddress"],
            "deviceLabel": describe_user_agent(row["userAgent"]),
            "current": bool(current_id) and str(row["id"]) == current_id,
            "updatedAt": iso(row["updatedAt"]),
        }
        for row in rows
    ]
    return data, meta, links


SESSION_RETENTION_AFTER_EXPIRY = timedelta(days=30)


def purge_expired(engine: Engine, now=None) -> int:
    """UserSessionService.purgeExpired: sessions that expired over 30 days ago are deleted."""
    cutoff = (now or now_utc()) - SESSION_RETENTION_AFTER_EXPIRY
    with engine.begin() as conn:
        return conn.execute(text('DELETE FROM user_sessions WHERE "expiresAt" < :cutoff'),
                            {"cutoff": cutoff}).rowcount

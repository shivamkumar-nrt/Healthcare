"""Rows as the NestJS service sees them: soft-delete aware loading (all appointment SQL helpers)."""

import re

from sqlalchemy import bindparam, text
from sqlalchemy.engine import Connection

from app.modules.appointments.entity.appointments_entity import (  # noqa: F401  (re-exported for callers of `db`)
    ACTIVE, CLINICIAN_ROLES, DEFAULT_TIME_ZONE, OPD_VISIT_TYPES, WAITING, age, clock, js,
    local_midnight, minutes_of, number, today_utc, wall_clock, zoned_now)


def rows(conn: Connection, sql: str, params: dict | None = None) -> list[dict]:
    """`IN :name` takes a list; an empty list matches nothing."""
    params = params or {}
    statement = text(sql)
    lists = [k for k, v in params.items()
             if isinstance(v, (list, tuple)) and re.search(rf"\bIN :{k}\b", sql)]
    if lists:
        statement = statement.bindparams(*(bindparam(k, expanding=True) for k in lists))
    return [{k: js(v) for k, v in row.items()}
            for row in conn.execute(statement, params).mappings()]


def one(conn: Connection, sql: str, params: dict | None = None) -> dict | None:
    found = rows(conn, sql, params)
    return found[0] if found else None


def keyed(conn: Connection, table: str, ids, *, deleted: bool = False, key: str = "id") -> dict:
    """{key: row} for a relation; soft-deleted rows are hidden unless asked for."""
    wanted = list({i for i in ids if i})
    if not wanted:
        return {}
    live = "" if deleted else ' AND "deletedAt" IS NULL'
    return {r[key]: r for r in rows(
        conn, f'SELECT * FROM {table} WHERE "{key}" IN :ids{live}', {"ids": wanted})}


def grouped(conn: Connection, table: str, column: str, ids, order: str = "",
            soft: bool = True) -> dict:
    wanted = list({i for i in ids if i})
    if not wanted:
        return {}
    live = ' AND "deletedAt" IS NULL' if soft else ""
    found: dict = {}
    for row in rows(conn, f'SELECT * FROM {table} WHERE "{column}" IN :ids{live}{order}',
                    {"ids": wanted}):
        found.setdefault(row[column], []).append(row)
    return found


def users(conn: Connection, ids, *, deleted: bool = False) -> dict:
    """Users with `profile` (and the profile's `department_ref` / `branch_ref`)."""
    found = keyed(conn, "users", ids, deleted=deleted)
    profiles = keyed(conn, "user_profiles", found, deleted=deleted, key="userId")
    departments = keyed(conn, "departments", [p["departmentId"] for p in profiles.values()])
    branches = keyed(conn, "branches", [p["branchId"] for p in profiles.values()])
    for user_id, user in found.items():
        profile = profiles.get(user_id)
        if profile:
            profile["department_ref"] = departments.get(profile["departmentId"])
            profile["branch_ref"] = branches.get(profile["branchId"])
        user["profile"] = profile
    return found


def time_zone(conn: Connection, tenant_id: str) -> str:
    row = one(conn, 'SELECT timezone FROM branding_settings WHERE "tenantId" = :tenant'
                    ' AND "deletedAt" IS NULL LIMIT 1', {"tenant": tenant_id})
    return (row and (row["timezone"] or "").strip()) or DEFAULT_TIME_ZONE

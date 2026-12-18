"""Shared by the second half of the IPD modules (discharge to AI)."""

import json
import re
from datetime import UTC, datetime
from decimal import ROUND_HALF_UP, Decimal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import Request
from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.core.activity import log_activity
from app.common.guards.auth import User, is_uuid
from app.core.branches import assert_branch_allowed, branch_filter_ids
from app.common.filters.errors import ApiError, bad_request, not_found


def uuid_pipe(*values: str) -> None:
    """ParseUUIDPipe."""
    if not all(is_uuid(value) for value in values):
        raise bad_request("Validation failed (uuid is expected)")


def conflict(message: str) -> ApiError:
    return ApiError(409, message)


def unprocessable(message: str) -> ApiError:
    return ApiError(422, message)


def rows(conn: Connection, sql: str, **params) -> list[dict]:
    return [dict(r) for r in conn.execute(text(sql), params).mappings()]


def row(conn: Connection, sql: str, **params) -> dict | None:
    found = conn.execute(text(sql), params).mappings().first()
    return dict(found) if found else None


def scalar(conn: Connection, sql: str, **params):
    return conn.execute(text(sql), params).scalar()


def _bound(values: dict) -> tuple[dict, dict]:
    """(placeholders, parameters); dicts and lists are stored as jsonb."""
    marks, params = {}, {}
    for key, value in values.items():
        if isinstance(value, (dict, list)):
            marks[key], params[key] = f"CAST(:{key} AS jsonb)", json.dumps(value)
        else:
            marks[key], params[key] = f":{key}", value
    return marks, params


def insert(conn: Connection, table: str, values: dict) -> str:
    """Column names come from the caller's code, never from a request."""
    marks, params = _bound(values)
    columns = ", ".join(f'"{key}"' for key in values)
    return str(conn.execute(text(
        f"INSERT INTO {table} ({columns}) VALUES ({', '.join(marks.values())}) RETURNING id"
    ), params).scalar_one())


def save(conn: Connection, table: str, before: dict, changes: dict) -> dict:
    """TypeORM's save of a loaded row: only changed columns, and updatedAt moves with them."""
    changed = {k: v for k, v in changes.items() if before.get(k) != v}
    if not changed:
        return before
    marks, params = _bound(changed)
    assignments = ", ".join(f'"{key}" = {mark}' for key, mark in marks.items())
    conn.execute(text(f'UPDATE {table} SET {assignments}, "updatedAt" = now() WHERE id = :_id'),
                 {**params, "_id": before["id"]})
    return {**before, **changed}


def utc_now() -> datetime:
    """What a column with utcWallClockTransformer stores for `new Date()`."""
    now = datetime.now(UTC)
    return now.replace(microsecond=now.microsecond // 1000 * 1000, tzinfo=None)


def clinic_day(moment: datetime, zone: str) -> str:
    """The clinic's calendar date of a naive UTC instant."""
    try:
        clinic = ZoneInfo(zone)
    except (ZoneInfoNotFoundError, ValueError):
        clinic = ZoneInfo("Asia/Kolkata")
    return moment.replace(tzinfo=UTC).astimezone(clinic).date().isoformat()


def active_branch(request: Request) -> str | None:
    return request.headers.get("x-active-branch-id")


def scope_where(conn: Connection, request: Request, user: User, column: str,
                params: dict, requested=None) -> str:
    """BranchScopeService.applyBranchFilter as SQL to append to a WHERE clause."""
    ids = branch_filter_ids(conn, user, active_branch(request), requested)
    if ids is None:
        return ""
    if not ids:
        return " AND 1 = 0"
    params["scope_branches"] = [str(i) for i in ids]
    return f" AND {column} = ANY(CAST(:scope_branches AS uuid[]))"


def _with_text_ids(found: dict) -> dict:
    for key, value in found.items():
        if key == "id" or key.endswith("Id"):
            found[key] = str(value) if value else None
    return found


def admission_in_branch(conn: Connection, user: User, admission_id: str) -> dict:
    """The lookup that checks the branch is one the user may work in, whatever is active."""
    found = row(conn, 'SELECT * FROM ipd_admissions WHERE id = :id AND "tenantId" = :tenant'
                      ' AND "deletedAt" IS NULL', id=admission_id, tenant=user.tenant_id)
    if not found:
        raise not_found("Admission not found")
    assert_branch_allowed(conn, user, str(found["branchId"]))
    return _with_text_ids(found)


def locale_key(value: str, numeric: bool = False) -> tuple:
    """String.prototype.localeCompare: punctuation, digits, letters; case breaks ties."""
    primary = []
    for part in re.findall(r"\d+|.", value, re.DOTALL):
        if part.isdigit():
            primary += [(1, int(part))] if numeric else [(1, int(c)) for c in part]
        elif part.isalpha():
            primary.append((2, part.casefold()))
        else:
            primary.append((0, part))
    return primary, value.swapcase()


def admission(conn: Connection, request: Request, user: User, admission_id: str) -> dict:
    params = {"id": admission_id, "tenant": user.tenant_id}
    scope = scope_where(conn, request, user, 'a."branchId"', params)
    found = row(conn, 'SELECT a.* FROM ipd_admissions a WHERE a.id = :id AND a."tenantId" = :tenant'
                      f' AND a."deletedAt" IS NULL{scope}', **params)
    if not found:
        raise not_found("Admission not found")
    return _with_text_ids(found)


def audit(conn: Connection, request: Request, user: User, action: str, entity_type: str,
          entity_id: str, new=None, old=None) -> None:
    log_activity(conn, request, user, action, entity_type, str(entity_id), old, new)


def staff_names(conn: Connection, ids, fallback: str = "Staff") -> dict:
    """userId -> "First Last"; every id asked for is present."""
    unique = list(dict.fromkeys(str(i) for i in ids if i))
    found = {}
    if unique:
        for p in rows(conn, 'SELECT "userId", "firstName", "lastName" FROM user_profiles'
                            ' WHERE "userId" = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL',
                      ids=unique):
            full = f"{p['firstName'] or ''} {p['lastName'] or ''}".strip()
            found[str(p["userId"])] = full or fallback
    return {**{i: fallback for i in unique}, **found}


def num(value):
    """Number(value ?? 0) as JSON writes it."""
    result = float(value or 0)
    return int(result) if result.is_integer() else result


def fixed(value, places: int = 2) -> str:
    """Number.prototype.toFixed, which rounds the exact binary value."""
    return str(Decimal(float(value)).quantize(Decimal(1).scaleb(-places), ROUND_HALF_UP))


def inr(value, places: int = 2) -> str:
    """`toLocaleString('en-IN', {maximumFractionDigits})`, without the currency sign."""
    amount = Decimal(repr(float(value))).quantize(Decimal(1).scaleb(-places), ROUND_HALF_UP)
    sign = "-" if amount < 0 else ""
    whole, _, fraction = f"{abs(amount):f}".partition(".")
    head, tail = whole[:-3], whole[-3:]
    groups = []
    while head:
        groups.insert(0, head[-2:])
        head = head[:-2]
    fraction = fraction.rstrip("0")
    return sign + ",".join([*groups, tail]) + (f".{fraction}" if fraction else "")

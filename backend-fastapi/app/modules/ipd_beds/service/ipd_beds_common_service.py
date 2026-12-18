"""Helpers shared by the IPD packages (ipd_*)."""

import json
import math
import uuid
from datetime import UTC, datetime

from fastapi import Request
from sqlalchemy.engine import Connection

from app.common.guards.auth import User, is_uuid
from app.core.branches import assert_branch_allowed, branch_filter_ids
from app.core.dto import check
from app.common.filters.errors import ApiError, bad_request
from app.core.query import query_object
from app.common.interceptors.response import iso_utc
from app.core.service_catalogue import plain_number
from app.common.pipes.validation import read_json
from app.modules.ipd_beds.repository import ipd_beds_repository as repository
from app.modules.ipd_beds.entity.ipd_beds_entity import VIEW
# The row helpers live in the repository; the ipd_* packages reach them through here.
from app.modules.ipd_beds.repository.ipd_beds_repository import insert, one, rows, update

# Every IPD timestamp column holds UTC wall-clock (utcWallClockTransformer).
iso = iso_utc
__all__ = ["VIEW", "iso", "iso_utc", "plain_number", "insert", "one", "rows", "update"]


def now() -> datetime:
    return datetime.now(UTC).replace(tzinfo=None)


def naive_utc(value: datetime) -> datetime:
    """A parsed instant as the column stores it."""
    return value.astimezone(UTC).replace(tzinfo=None) if value.tzinfo else value


def conflict(message: str) -> ApiError:
    return ApiError(409, message)


def to_number(value):
    """class-transformer's @Type(() => Number)."""
    if value is None or isinstance(value, (list, dict)):
        return value
    try:
        return float(value.strip() or 0) if isinstance(value, str) else float(value)
    except ValueError:
        return math.nan


def uuid_param(value: str) -> str:
    """ParseUUIDPipe."""
    if not is_uuid(value):
        raise bad_request("Validation failed (uuid is expected)")
    return value


def query_dto(request: Request, fields: dict) -> dict:
    return check(query_object(request), fields)


async def body_dto(request: Request, fields: dict) -> dict:
    return check(await read_json(request), fields)


def trimmed(value) -> str | None:
    """`value?.trim() || null`."""
    return (value or "").strip() or None


def clamp_limit(raw, fallback: int, maximum: int) -> int:
    if raw is None:
        return fallback
    try:
        value = float(raw.strip() or 0) if isinstance(raw, str) else float(raw)
    except (TypeError, ValueError):
        return fallback
    if not math.isfinite(value) or math.floor(value) < 1:
        return fallback
    return min(math.floor(value), maximum)


def active_branch(request: Request) -> str | None:
    return request.headers.get("x-active-branch-id")


def branch_condition(conn: Connection, request: Request, user: User, column: str,
                     where: list, params: dict, requested=None) -> None:
    """applyBranchFilter."""
    ids = branch_filter_ids(conn, user, active_branch(request), requested)
    if ids is None:
        return
    if not ids:
        where.append("1 = 0")
        return
    name = f"branches{len(params)}"
    where.append(f"{column} = ANY(CAST(:{name} AS uuid[]))")
    params[name] = ids


def check_branch(conn: Connection, user: User, branch_id) -> None:
    assert_branch_allowed(conn, user, str(branch_id))


def audit(conn: Connection, request: Request, user: User, action: str, entity_type: str,
          entity_id, new=None, old=None) -> None:
    """IpdAuditService.record, inside the caller's transaction. Unlike the HTTP
    interceptor's entries these are not masked."""
    repository.insert_activity_log(conn, {
        "tenant": user.tenant_id, "user": user.id,
        "namespace": {"ADMIN": "admin", "PATIENT": "patient"}.get(user.type, "tenant"),
        "action": action, "type": entity_type, "entity": str(entity_id),
        "old": None if old is None else json.dumps(old),
        "new": None if new is None else json.dumps(new),
        "request_id": request.headers.get("x-request-id") or str(uuid.uuid4()),
        "ip": request.client.host if request.client else None,
        "agent": request.headers.get("user-agent")})

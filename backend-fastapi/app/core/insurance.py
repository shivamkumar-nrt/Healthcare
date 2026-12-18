"""Shared by the insurance modules: entity loading, branch scope, journal and DTO helpers."""

import json
from datetime import UTC, date, datetime
from decimal import ROUND_HALF_UP, Decimal
from uuid import UUID, uuid4

from fastapi import Request
from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.core import dto, nest_rules
from app.core.activity import log_activity
from app.common.guards.auth import User
from app.core.branches import assert_branch_allowed, branch_filter_ids
from app.common.filters.errors import not_found
from app.core.iso8601 import date_string
from app.core.jsnum import to_number
from app.common.interceptors.response import iso_utc


def plain(value):
    """A column value as TypeORM hands it to the app (dates stay text, numerics too)."""
    if isinstance(value, datetime):
        return value
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, Decimal):
        return str(value)
    if isinstance(value, UUID):
        return str(value)
    return value


def load(conn: Connection, table: str, row_id, tenant_id: str | None = None,
         lock: bool = False) -> dict | None:
    """A live row by id. Table names come from the code, never from a request."""
    if row_id is None:
        return None
    sql = f'SELECT * FROM {table} WHERE id = :id AND "deletedAt" IS NULL'
    params = {"id": str(row_id)}
    if tenant_id is not None:
        sql += ' AND "tenantId" = :tenant'
        params["tenant"] = tenant_id
    if lock:
        sql += " FOR UPDATE"
    row = conn.execute(text(sql), params).mappings().first()
    return None if row is None else {k: plain(v) for k, v in row.items()}


def attach(conn: Connection, entity: dict, relations: dict) -> dict:
    """`relations` is {name: (fk column, table, nested relations)}; soft-deleted ones are null."""
    for name, (column, table, nested) in relations.items():
        related = load(conn, table, entity.get(column))
        if related is not None and nested:
            attach(conn, related, nested)
        entity[name] = related
    return entity


def find(conn: Connection, user: User, table: str, row_id: str, missing: str,
         relations: dict | None = None, lock: bool = False) -> dict:
    """findOrThrow: tenant-scoped, then the branch must be one the caller may reach."""
    entity = load(conn, table, row_id, user.tenant_id, lock)
    if entity is None:
        raise not_found(missing)
    assert_branch_allowed(conn, user, entity["branchId"])
    return attach(conn, entity, relations or {})


def journaled(value):
    """maskSensitiveFields leaves a Date as {}."""
    if isinstance(value, dict):
        return {k: journaled(v) for k, v in value.items()}
    if isinstance(value, list):
        return [journaled(v) for v in value]
    if isinstance(value, datetime):
        return {}
    return plain(value)


def journal(conn: Connection, request: Request, user: User, action: str, entity_type: str,
            entity_id: str, old, new) -> None:
    log_activity(conn, request, user, action, entity_type, entity_id,
                 None if old is None else journaled(old), None if new is None else journaled(new))


def iso(value) -> str | None:
    """A Date in a response: naive columns hold UTC, timestamptz ones are aware."""
    if value is not None and value.tzinfo is not None:
        value = value.astimezone(UTC)
    return iso_utc(value)


def num(value):
    """Number(column) with null kept."""
    if value is None:
        return None
    result = float(value)
    return int(result) if result.is_integer() else result


def fixed2(value) -> str | None:
    """Number.prototype.toFixed(2)."""
    if value is None:
        return None
    return str(Decimal(value).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP))


def clean(value):
    """`x?.trim() || null`."""
    return (value or "").strip() or None


def branch_scope(conn: Connection, request: Request, user: User, column: str,
                 where: list, params: dict) -> None:
    """applyBranchFilter, with the optional ?branchId= of a list route."""
    requested = request.query_params.getlist("branchId")
    ids = branch_filter_ids(
        conn, user, request.headers.get("x-active-branch-id"),
        requested[0] if len(requested) == 1 else requested or None)
    if ids is None:
        return
    if not ids:
        where.append("1 = 0")
        return
    keys = []
    for index, branch_id in enumerate(ids):
        params[f"branch{index}"] = branch_id
        keys.append(f":branch{index}")
    where.append(f"{column} IN ({', '.join(keys)})")


def check_branch_query(request: Request) -> None:
    """@Query('branchId', new ParseUUIDPipe({ optional: true }))."""
    requested = request.query_params.getlist("branchId")
    if requested:
        nest_rules.parse_uuid_pipe(",".join(requested))


def id_param(value: str) -> str:
    """InsuranceMasterParamsDto."""
    nest_rules.params_dto(id=value)
    return value


def validate(body, fields: dict, numeric: tuple = ()) -> dict:
    """ValidationPipe with @Type(() => Number) applied to `numeric` first."""
    body = dict(body) if isinstance(body, dict) else {}
    for name in numeric:
        if body.get(name) is not None:
            value = body[name]
            body[name] = (
                [to_number(v) for v in value] if isinstance(value, list)
                else float("nan") if isinstance(value, dict) else to_number(value))
    return dto.check(body, fields)


# --- DTO field shorthands -------------------------------------------------

def uuid_field(key: str, optional: bool = False) -> dto.Field:
    return dto.Field(*nest_rules.uuid_value(key), optional=optional)


def text_field(key: str, maximum: int, minimum: int = 0, optional: bool = False) -> dto.Field:
    return dto.Field(*dto.string(key, maximum, minimum), optional=optional)


def bool_field(key: str, optional: bool = True) -> dto.Field:
    return dto.Field(*dto.boolean(key), optional=optional)


def date_field(key: str, optional: bool = False) -> dto.Field:
    return dto.Field(*date_string(key), optional=optional)


def in_field(key: str, values: tuple, optional: bool = False) -> dto.Field:
    return dto.Field(*dto.one_of(key, values), optional=optional)


def number_field(key: str, low, high=None, decimals: int | None = None,
                 optional: bool = False) -> dto.Field:
    return dto.Field(*dto.number(key, low, high, decimals), optional=optional)


def journal_as_sent(conn: Connection, request: Request, user: User, action: str,
                    entity_type: str, entity_id: str, old, new) -> None:
    """For the services that journal a response without masking it."""
    conn.execute(
        text('INSERT INTO activity_logs ("tenantId", "actorUserId", "actorNamespace", action,'
             ' "entityType", "entityId", "oldData", "newData", "requestId", ip, "userAgent")'
             " VALUES (:tenant, :user, :namespace, :action, :type, :entity,"
             " CAST(:old AS jsonb), CAST(:new AS jsonb), :request_id, :ip, :agent)"),
        {"tenant": user.tenant_id, "user": user.id,
         "namespace": {"ADMIN": "admin", "PATIENT": "patient"}.get(user.type, "tenant"),
         "action": action, "type": entity_type, "entity": entity_id,
         "old": None if old is None else json.dumps(old),
         "new": None if new is None else json.dumps(new),
         "request_id": request.headers.get("x-request-id") or str(uuid4()),
         "ip": request.client.host if request.client else None,
         "agent": request.headers.get("user-agent")})

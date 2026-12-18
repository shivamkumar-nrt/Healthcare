"""Shared by the pharmacy_core_* packages: rows as the NestJS entities serialise,
request validation, the branch-scope interceptor, cost visibility, codes and the journal.
"""

import json
import re
import uuid
from datetime import date, datetime
from decimal import Decimal

from fastapi import Request
from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.core.activity import log_activity
from app.common.guards.auth import User, is_uuid
from app.core.branches import assert_branch_allowed, resolve_scope
from app.core.dto import Field, check, uuid_value
from app.common.filters.errors import ApiError, bad_request, forbidden, not_found
from app.core.jsnum import local_iso, to_number
from app.common.guards.permissions import assert_permission
from app.common.interceptors.response import iso_utc, success
from app.common.pipes.validation import read_json

# ------------------------------------------------------------------ values and rows

UTC_COLUMNS = ("createdAt", "updatedAt", "deletedAt")


def num(value):
    """Number(x): 12.00 is 12, None is 0."""
    result = float(value or 0)
    return int(result) if result.is_integer() else result


def num_or_none(value):
    return None if value is None else num(value)


def plain(name: str, value):
    """One column as TypeORM hands it to JSON: numerics stay text."""
    if isinstance(value, uuid.UUID):
        return str(value)
    if isinstance(value, Decimal):
        return format(value, "f")
    if isinstance(value, datetime):
        return iso_utc(value) if name in UTC_COLUMNS else local_iso(value)
    if isinstance(value, date):
        return value.isoformat()
    return value


def entity(row) -> dict | None:
    return None if row is None else {k: plain(k, v) for k, v in row.items()}


def fetch_all(conn: Connection, sql: str, **params) -> list[dict]:
    return [dict(row) for row in conn.execute(text(sql), params).mappings()]


def fetch_one(conn: Connection, sql: str, **params) -> dict | None:
    row = conn.execute(text(sql), params).mappings().first()
    return dict(row) if row else None


def scalar(conn: Connection, sql: str, **params):
    return conn.execute(text(sql), params).scalar()


def find(conn: Connection, table: str, tenant_id: str, row_id, *, deleted: bool = False,
         lock: bool = False) -> dict | None:
    """One raw row of this clinic. `table` is always a literal from our own code."""
    if not is_uuid(str(row_id)):
        return None
    live = "" if deleted else ' AND "deletedAt" IS NULL'
    return fetch_one(conn, f'SELECT * FROM {table} WHERE id = :id AND "tenantId" = :tenant{live}'
                           f'{" FOR UPDATE" if lock else ""}', id=row_id, tenant=tenant_id)


def find_or_404(conn, table, tenant_id, row_id, message: str, **kwargs) -> dict:
    row = find(conn, table, tenant_id, row_id, **kwargs)
    if not row:
        raise not_found(message)
    return row


def _bind(value):
    return json.dumps(value) if isinstance(value, dict) else value


def insert(conn: Connection, table: str, values: dict) -> dict:
    """`values` keys are column names from our own code, never from a request."""
    columns = ", ".join(f'"{k}"' for k in values)
    marks = ", ".join(f":p{i}" for i in range(len(values)))
    params = {f"p{i}": _bind(v) for i, v in enumerate(values.values())}
    return dict(conn.execute(
        text(f"INSERT INTO {table} ({columns}) VALUES ({marks}) RETURNING *"),
        params).mappings().one())


def _same(old, new) -> bool:
    if old is None or new is None:
        return old is None and new is None
    if isinstance(old, Decimal):
        return old == Decimal(str(new))
    if isinstance(old, (date, datetime, uuid.UUID)):
        return str(old) == str(new)
    return old == new


def update(conn: Connection, table: str, row: dict, values: dict, *, touch: bool = True) -> dict:
    """TypeORM's save: writes only changed columns and moves updatedAt only then."""
    changed = {k: v for k, v in values.items() if not _same(row.get(k), v)}
    if not changed:
        return row
    sets = [f'"{k}" = :p{i}' for i, k in enumerate(changed)]
    if touch and "updatedAt" in row:
        sets.append('"updatedAt" = now()')
    params = {f"p{i}": _bind(v) for i, v in enumerate(changed.values())}
    saved = conn.execute(
        text(f"UPDATE {table} SET {', '.join(sets)} WHERE id = :id AND \"tenantId\" = :tenant"
             " RETURNING *"),
        {**params, "id": row["id"], "tenant": row["tenantId"]}).mappings().one()
    row.update(saved)
    return row


def soft_delete(conn: Connection, table: str, tenant_id: str, row_id) -> None:
    conn.execute(text(f'UPDATE {table} SET "deletedAt" = now(), "updatedAt" = now()'
                      ' WHERE id = :id AND "tenantId" = :tenant'),
                 {"id": row_id, "tenant": tenant_id})


# ------------------------------------------------------------------ requests

def query_dict(request: Request) -> dict:
    """The query string as Fastify parses it: a repeated key is a list."""
    out: dict = {}
    for key, value in request.query_params.multi_items():
        if key in out:
            out[key] = (out[key] if isinstance(out[key], list) else [out[key]]) + [value]
        else:
            out[key] = value
    return out


def dto_query(query: dict, fields: dict, numbers: tuple = (), booleans: tuple = ()) -> dict:
    """A @Query() DTO: `numbers` carry @Type(() => Number), `booleans` a 'true' transform."""
    data = dict(query)
    for name in numbers:
        if name in data and not isinstance(data[name], list):
            data[name] = to_number(data[name])
    for name in booleans:
        if data.get(name) in ("true", "false"):
            data[name] = data[name] == "true"
    return check(data, fields)


def param_id(value: str, key: str = "id") -> str:
    """A `@Param()` DTO with @IsUUID()."""
    check({key: value}, {key: Field(*uuid_value(key))})
    return value


def pipe_uuid(value: str | None, optional: bool = False) -> str | None:
    """ParseUUIDPipe."""
    if value is None and optional:
        return None
    if not is_uuid(value):
        raise bad_request("Validation failed (uuid is expected)")
    return value


async def body_of(request: Request) -> dict:
    body = await read_json(request)
    return body if isinstance(body, dict) else {}


def created(data, message: str) -> dict:
    """A NestJS @Post answers HTTP 201 with statusCode 200 in the body."""
    return success(data, message)


def conflict(message: str) -> ApiError:
    return ApiError(409, message)


# ------------------------------------------------------- the branch-scope interceptor

_COUNTER_KEYS = ("pharmacyId", "sourcePharmacyId", "destinationPharmacyId")


def _uuid_of(value) -> str | None:
    return value.strip() if isinstance(value, str) and is_uuid(value.strip()) else None


def scoped_query(conn: Connection, user: User, request: Request,
                 takes_branch: bool = False) -> dict:
    """PharmacyBranchScopeInterceptor, for every GET: call it before validating.
    `takes_branch`: the route's @Query() DTO declares branchId."""
    query = query_dict(request)
    ids = [i for i in dict.fromkeys(_uuid_of(query.get(k)) for k in _COUNTER_KEYS) if i]
    counters = []
    if ids:
        counters = fetch_all(
            conn, 'SELECT id, "branchId" FROM pharmacy_locations WHERE "tenantId" = :t'
                  ' AND id = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL',
            t=user.tenant_id, ids=ids)
    for counter in counters:
        if counter["branchId"]:
            assert_branch_allowed(conn, user, str(counter["branchId"]))
    named = _uuid_of(query.get("branchId"))
    if named:
        assert_branch_allowed(conn, user, named)
        return query
    if not takes_branch:
        return query
    if len(counters) == 1 and counters[0]["branchId"]:
        query["branchId"] = str(counters[0]["branchId"])
        return query
    scope = resolve_scope(conn, user)
    active = (request.headers.get("x-active-branch-id") or "").strip()
    if active and active in scope.branch_ids:
        query["branchId"] = active
    elif not scope.tenant_wide:
        if not scope.branch_ids:
            raise forbidden(
                "You are not assigned to any branch. Ask an admin to add you to one.")
        query["branchId"] = scope.branch_ids[0]
    return query


def assert_record_branch(conn: Connection, user: User, branch_id) -> None:
    if branch_id:
        assert_branch_allowed(conn, user, str(branch_id))


# ------------------------------------------------------------------ cost visibility

COST_FIELDS = frozenset((
    "purchasePrice", "marginAmount", "marginPercent", "margin", "cogs", "landedCost", "costPrice",
    "unitCost", "totalCost", "stockValue", "totalStockValue", "inventoryValue", "varianceValue",
    "nearExpiryValueAtRisk", "ptr", "pts", "costOfGoodsSold", "costAmount", "profitAmount",
    "lossAmount", "lostValue", "totalLostValue",
))


def has_permission(conn: Connection, user: User, key: str) -> bool:
    try:
        assert_permission(conn, user.id, user.type, key, user.tenant_id)
    except ApiError:
        return False
    return True


def may_see_costs(conn: Connection, user: User) -> bool:
    return has_permission(conn, user, "tenant:pharmacy.costs:read")


def redact(value, extra: tuple = ()):
    hidden = COST_FIELDS | set(extra)
    if isinstance(value, list):
        return [redact(v, extra) for v in value]
    if isinstance(value, dict):
        return {k: redact(v, extra) for k, v in value.items() if k not in hidden}
    return value


def with_costs(conn: Connection, user: User, payload, extra: tuple = ()):
    return payload if may_see_costs(conn, user) else redact(payload, extra)


# ------------------------------------------------------------------ codes and journal

def next_sequence(conn: Connection, tenant_id: str, scope: str, count: int = 1) -> int:
    """The last number of a freshly claimed run of a tenant-wide series."""
    row = fetch_one(conn, 'SELECT * FROM pharmacy_code_counters WHERE "tenantId" = :t'
                          ' AND scope = :s AND "branchId" IS NULL AND "financialYear" IS NULL'
                          ' AND "deletedAt" IS NULL FOR UPDATE', t=tenant_id, s=scope)
    if row:
        update(conn, "pharmacy_code_counters", row, {"lastNumber": row["lastNumber"] + count})
        return row["lastNumber"]
    insert(conn, "pharmacy_code_counters",
           {"tenantId": tenant_id, "scope": scope, "lastNumber": count})
    return count


def next_code(conn: Connection, tenant_id: str, scope: str) -> str:
    return f"{scope}-{next_sequence(conn, tenant_id, scope):06d}"


# Date values: maskSensitiveFields walks a Date as an empty object.
_ISO = re.compile(r"\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z")


def _journal_dates(value):
    if isinstance(value, dict):
        return {k: _journal_dates(v) for k, v in value.items()}
    if isinstance(value, list):
        return [_journal_dates(v) for v in value]
    if isinstance(value, str) and _ISO.fullmatch(value):
        return {}
    return value


def journal(conn: Connection, request: Request, user: User, action: str, entity_type: str,
            entity_id, old: dict | None, new: dict | None) -> None:
    """ActivityLogService.log with entities or DTOs as `entity()` renders them."""
    log_activity(conn, request, user, action, entity_type, str(entity_id),
                 None if old is None else _journal_dates(old),
                 None if new is None else _journal_dates(new))

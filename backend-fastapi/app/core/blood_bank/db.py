"""Row access for the blood bank tables, standing in for the TypeORM repositories.

Rows are dicts keyed by the column names, shaped like the NestJS entities:
ids are strings, `date` columns are 'YYYY-MM-DD' strings, and every timestamp
is an aware `datetime`. Writes take the same shapes and convert back, so no
caller deals with the UTC / local-time split of the columns.

Table and column names are constants of the calling code, never request data.
"""

import json
from contextlib import contextmanager
from datetime import UTC, date, datetime
from uuid import UUID

from sqlalchemy import bindparam, text
from sqlalchemy.engine import Connection
from sqlalchemy.exc import IntegrityError

from app.common.filters.errors import ApiError

# Filled by Postgres in a UTC session; every other zoneless timestamp is local time.
_UTC_COLUMNS = ("createdAt", "updatedAt", "deletedAt")
_VERSIONED = ("blood_bank_units", "blood_bank_components")


def iso(value: datetime | None) -> str | None:
    """`Date.toJSON()`."""
    if value is None:
        return None
    value = value.astimezone(UTC)
    return f"{value:%Y-%m-%dT%H:%M:%S}.{value.microsecond // 1000:03d}Z"


def now() -> datetime:
    """`new Date()`: aware, to the millisecond."""
    current = datetime.now().astimezone()
    return current.replace(microsecond=current.microsecond // 1000 * 1000)


def to_local(value: datetime) -> datetime:
    """Naive local wall-clock, what a business `timestamp` column holds."""
    return value.astimezone().replace(tzinfo=None) if value.tzinfo else value


def read_value(column: str, value):
    if isinstance(value, datetime):
        if value.tzinfo:
            return value
        return value.replace(tzinfo=UTC) if column in _UTC_COLUMNS else value.astimezone()
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, UUID):
        return str(value)
    return value


def _json_default(value):
    return iso(value) if isinstance(value, datetime) else str(value)


def _local(value):
    return to_local(value) if isinstance(value, datetime) else value


def _bind(sql: str, params: dict):
    """Lists expand into `IN :name`; datetimes become local wall-clock."""
    statement, values, expanding = text(sql), {}, []
    for name, value in params.items():
        if isinstance(value, (list, tuple, set, frozenset)):
            values[name] = [_local(v) for v in value]
            expanding.append(bindparam(name, expanding=True))
        else:
            values[name] = _local(value)
    return (statement.bindparams(*expanding) if expanding else statement), values


def execute(conn: Connection, sql: str, **params):
    statement, values = _bind(sql, params)
    return conn.execute(statement, values)


def rows(conn: Connection, sql: str, **params) -> list[dict]:
    return [{k: read_value(k, v) for k, v in item.items()}
            for item in execute(conn, sql, **params).mappings()]


def row(conn: Connection, sql: str, **params) -> dict | None:
    found = rows(conn, sql, **params)
    return found[0] if found else None


def scalar(conn: Connection, sql: str, **params):
    return read_value("", execute(conn, sql, **params).scalar())


def _where(tenant_id: str, equals: dict, deleted: bool) -> tuple[str, dict]:
    """A None value matches NULL; a list matches any of its members."""
    parts, params = ['"tenantId" = :tenant'], {"tenant": tenant_id}
    if not deleted:
        parts.append('"deletedAt" IS NULL')
    for index, (column, value) in enumerate(equals.items()):
        name = f"w{index}"
        if value is None:
            parts.append(f'"{column}" IS NULL')
            continue
        if isinstance(value, (list, tuple, set, frozenset)):
            if not value:
                parts.append("FALSE")
                continue
            parts.append(f'"{column}" IN :{name}')
        else:
            parts.append(f'"{column}" = :{name}')
        params[name] = value
    return " AND ".join(parts), params


def find(conn: Connection, table: str, tenant_id: str, *, order: str | None = None,
         limit: int | None = None, lock: bool = False, deleted: bool = False,
         **equals) -> list[dict]:
    """repo.find: `order` is SQL, e.g. '"name" ASC'; `deleted` is withDeleted."""
    where, params = _where(tenant_id, equals, deleted)
    sql = f"SELECT * FROM {table} WHERE {where}"
    if order:
        sql += f" ORDER BY {order}"
    if limit is not None:
        sql += f" LIMIT {int(limit)}"
    if lock:
        sql += " FOR UPDATE"
    return rows(conn, sql, **params)


def find_one(conn: Connection, table: str, tenant_id: str, *, lock: bool = False,
             order: str | None = None, deleted: bool = False, **equals) -> dict | None:
    """repo.findOne; `lock` is pessimistic_write."""
    found = find(conn, table, tenant_id, order=order, limit=1, lock=lock, deleted=deleted,
                 **equals)
    return found[0] if found else None


def count(conn: Connection, table: str, tenant_id: str, **equals) -> int:
    where, params = _where(tenant_id, equals, False)
    return scalar(conn, f"SELECT count(*) FROM {table} WHERE {where}", **params)


def _value(value, params: dict, name: str) -> str:
    if isinstance(value, (dict, list)):  # every such column is jsonb
        params[name] = json.dumps(value, default=_json_default)
        return f"CAST(:{name} AS jsonb)"
    params[name] = value
    return f":{name}"


def insert(conn: Connection, table: str, values: dict) -> dict:
    """repo.insert / save of a new row; columns left out take the database default."""
    if table in _VERSIONED:
        values = {"version": 1, **values}
    params: dict = {}
    marks = [_value(v, params, f"v{i}") for i, v in enumerate(values.values())]
    columns = ", ".join(f'"{c}"' for c in values)
    return row(conn, f"INSERT INTO {table} ({columns}) VALUES ({', '.join(marks)}) RETURNING *",
               **params)


def update(conn: Connection, table: str, current: dict, changes: dict) -> dict:
    """repo.save of a loaded row: writes only what differs, moves updatedAt (and the
    version of units and components), and returns the row as it now is."""
    changed = {k: v for k, v in changes.items() if k not in current or current[k] != v}
    if not changed:
        return current
    params: dict = {"id": current["id"]}
    sets = [f'"{c}" = {_value(v, params, f"v{i}")}' for i, (c, v) in enumerate(changed.items())]
    sets.append('"updatedAt" = now()')
    if table in _VERSIONED:
        sets.append('"version" = "version" + 1')
    return row(conn, f"UPDATE {table} SET {', '.join(sets)} WHERE id = :id RETURNING *", **params)


def soft_delete(conn: Connection, table: str, tenant_id: str, row_id: str) -> None:
    execute(conn, f'UPDATE {table} SET "deletedAt" = now(), "updatedAt" = now()'
                  ' WHERE id = :id AND "tenantId" = :tenant', id=row_id, tenant=tenant_id)


def is_unique_violation(error: Exception) -> bool:
    return isinstance(error, IntegrityError) and getattr(error.orig, "pgcode", None) == "23505"


@contextmanager
def unique_conflict(message: str):
    """saveOrConflict: the unique index wins a race, and the loser gets a 409.
    The transaction is aborted by then, so let the error leave it."""
    try:
        yield
    except IntegrityError as error:
        if not is_unique_violation(error):
            raise
        raise ApiError(409, message) from None

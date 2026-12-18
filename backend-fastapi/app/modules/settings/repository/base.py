"""The one-row-per-tenant store the settings screens share. All SQL; owns no transactions."""

import json

from sqlalchemy import text
from sqlalchemy.engine import Connection


def _bind(values: dict) -> dict:
    return {k: json.dumps(v) if isinstance(v, (dict, list)) else v for k, v in values.items()}


def _cast(name: str, value) -> str:
    return f"CAST(:{name} AS jsonb)" if isinstance(value, (dict, list)) else f":{name}"


def find_row(conn: Connection, table: str, tenant_id: str):
    return conn.execute(
        text(f'SELECT * FROM {table} WHERE "tenantId" = :t AND "deletedAt" IS NULL'),
        {"t": tenant_id}).mappings().first()


def insert_row(conn: Connection, table: str, values: dict):
    columns = ", ".join(f'"{k}"' for k in values)
    slots = ", ".join(_cast(k, v) for k, v in values.items())
    return conn.execute(
        text(f"INSERT INTO {table} ({columns}) VALUES ({slots}) RETURNING *"),
        _bind(values)).mappings().one()


def get_or_create(conn: Connection, table: str, tenant_id: str, **defaults):
    return find_row(conn, table, tenant_id) or insert_row(
        conn, table, {"tenantId": tenant_id, **defaults})


def save_row(conn: Connection, table: str, row, changes: dict):
    """TypeORM save: only changed columns are written. updatedAt keeps its value, as in
    NestJS, where the timestamp transformer writes the loaded one back."""
    changed = {k: v for k, v in changes.items() if row[k] != v}
    if not changed:
        return row
    assignments = ", ".join(f'"{k}" = {_cast(k, v)}' for k, v in changed.items())
    return conn.execute(
        text(f"UPDATE {table} SET {assignments} WHERE id = :_id RETURNING *"),
        {**_bind(changed), "_id": row["id"]}).mappings().one()


def tenant_id_by_slug(conn: Connection, slug: str):
    found = conn.execute(
        text('SELECT id FROM tenants WHERE slug = :s AND "deletedAt" IS NULL'),
        {"s": slug}).scalar()
    return None if found is None else str(found)

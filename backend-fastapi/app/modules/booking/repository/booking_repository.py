"""Generic booking SQL: a tenant's live row by id, and jsonb-aware insert and update.

Table and column names are literals of the booking code; client values are bound."""

import json

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.appointments.repository import appointments_repository as db
from app.modules.booking.entity.booking_entity import LIVE


def own(conn: Connection, table: str, tenant: str, row_id) -> dict | None:
    """`table` is fixed in code."""
    return db.one(conn, f'SELECT * FROM {table} WHERE id = :id AND "tenantId" = :tenant'
                        f" AND {LIVE}", {"id": row_id, "tenant": tenant})


def _bound(values: dict) -> tuple[dict, dict]:
    """(placeholders, parameters); lists and dicts are stored as jsonb."""
    holders, params = {}, {}
    for key, value in values.items():
        nested = isinstance(value, (list, dict))
        holders[key] = f"CAST(:{key} AS jsonb)" if nested else f":{key}"
        params[key] = json.dumps(value) if nested else value
    return holders, params


def insert(conn: Connection, table: str, values: dict) -> str:
    """`values` keys are column names fixed in code."""
    holders, params = _bound(values)
    columns = ", ".join(f'"{k}"' for k in values)
    return str(conn.execute(
        text(f"INSERT INTO {table} ({columns}) VALUES ({', '.join(holders.values())})"
             " RETURNING id"), params).scalar_one())


def save(conn: Connection, table: str, row_id, values: dict) -> None:
    holders, params = _bound(values)
    changes = ", ".join(f'"{k}" = {holder}' for k, holder in holders.items())
    conn.execute(text(f'UPDATE {table} SET {changes}, "updatedAt" = now() WHERE id = :_id'),
                 {**params, "_id": row_id})


def mark_confirmation_sent(conn: Connection, group_id) -> None:
    conn.execute(text('UPDATE booking_groups SET "confirmationSentAt" = now(),'
                      ' "updatedAt" = now() WHERE id = :id'), {"id": group_id})

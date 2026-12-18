"""All SQL for onboarding. Receives an open connection; owns no transactions.

Table and column names passed here are literals written in this package, never input.
"""

from sqlalchemy import text
from sqlalchemy.engine import Connection


def one(conn: Connection, table: str, *, deleted_too: bool = False, **where) -> dict | None:
    clause = " AND ".join(f'"{key}" = :{key}' for key in where)
    if not deleted_too:
        clause += ' AND "deletedAt" IS NULL'
    row = conn.execute(
        text(f"SELECT * FROM {table} WHERE {clause} LIMIT 1"),
        {key: str(value) for key, value in where.items()},
    ).mappings().first()
    return dict(row) if row else None


def insert(conn: Connection, table: str, values: dict):
    columns = ", ".join(f'"{key}"' for key in values)
    binds = ", ".join(f":{key}" for key in values)
    return conn.execute(
        text(f"INSERT INTO {table} ({columns}) VALUES ({binds}) RETURNING id"), values
    ).scalar_one()


def update_where(conn: Connection, table: str, changes: dict, where: dict) -> None:
    sets = ", ".join(f'"{key}" = :{key}' for key in changes)
    clause = " AND ".join(f'"{key}" = :w_{key}' for key in where)
    conn.execute(
        text(f'UPDATE {table} SET {sets}, "updatedAt" = now() WHERE {clause}'),
        {**changes, **{f"w_{key}": value for key, value in where.items()}},
    )


def _same(a, b) -> bool:
    if a is None or b is None:
        return a is b
    return a == b or str(a) == str(b)


def save(conn: Connection, table: str, row: dict, changes: dict) -> None:
    """TypeORM `save`: only changed columns are written, and only then `updatedAt` moves."""
    changed = {key: value for key, value in changes.items() if not _same(row.get(key), value)}
    if changed:
        update_where(conn, table, changed, {"id": row["id"]})
    row.update(changes)


def is_unique_violation(error, table: str | None = None) -> bool:
    original = error.orig
    if getattr(original, "pgcode", None) != "23505":
        return False
    if table is None:
        return True
    diag = original.diag
    return diag.table_name == table and (diag.message_detail or "").startswith("Key (slug)=")


def oldest_gateway_settings(conn: Connection) -> dict:
    """getOrCreate with no clinic: NestJS takes the oldest row, whosever it is."""
    query = text('SELECT * FROM payment_gateway_settings WHERE "deletedAt" IS NULL'
                 ' ORDER BY "createdAt" LIMIT 1')
    row = conn.execute(query).mappings().first()
    if not row:
        conn.execute(text("INSERT INTO payment_gateway_settings DEFAULT VALUES"))
        row = conn.execute(query).mappings().first()
    return dict(row)

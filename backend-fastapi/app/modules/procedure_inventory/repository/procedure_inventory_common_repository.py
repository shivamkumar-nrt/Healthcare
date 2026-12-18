"""SQL shared by the procedure-inventory repositories (and the procedure modules)."""

from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import text

from app.modules.procedure_inventory.entity.procedure_inventory_entity import LIVE


def insert(conn, table: str, values: dict) -> str:
    """`values` keys are column names fixed in code, never client input."""
    columns = ", ".join(f'"{k}"' for k in values)
    holders = ", ".join(f":{k}" for k in values)
    return str(conn.execute(
        text(f"INSERT INTO {table} ({columns}) VALUES ({holders}) RETURNING id"), values
    ).scalar_one())


def _differs(stored, value) -> bool:
    if stored is None or value is None:
        return stored is not value
    if isinstance(stored, Decimal):
        return float(stored) != float(value)
    if isinstance(stored, (date, datetime)) or not isinstance(value, (bool, int, float)):
        return str(stored) != str(value)
    return stored != value


def save(conn, table: str, row, values: dict) -> bool:
    """TypeORM save: only changed columns are written, so `updatedAt` stays otherwise."""
    changed = {k: v for k, v in values.items() if _differs(row[k], v)}
    if changed:
        sets = ", ".join(f'"{k}" = :{k}' for k in changed)
        conn.execute(text(f'UPDATE {table} SET {sets}, "updatedAt" = now() WHERE id = :_id'),
                     {**changed, "_id": row["id"]})
    return bool(changed)


def soft_delete(conn, table: str, row_id) -> None:
    conn.execute(text(f'UPDATE {table} SET "deletedAt" = now() WHERE id = :id'), {"id": row_id})


def find_existing_id(conn, table: str, tenant_id: str, by_code: bool, value: str):
    """The id of a live row with this code (or name), for imports."""
    match = "LOWER(code) = :value" if by_code else "LOWER(name) = :value"
    return conn.execute(
        text(f'SELECT id::text FROM {table} WHERE "tenantId" = :tenant'
             f" AND {LIVE} AND {match} LIMIT 1"),
        {"tenant": tenant_id, "value": value}).scalar()


def counter_row(conn, tenant_id: str, scope: str):
    return conn.execute(
        text('SELECT id, "lastNumber" FROM procedure_consumable_code_counters'
             f' WHERE "tenantId" = :tenant AND scope = :scope AND {LIVE} FOR UPDATE'),
        {"tenant": tenant_id, "scope": scope},
    ).first()


def bump_counter(conn, counter_id, value: int) -> None:
    conn.execute(
        text('UPDATE procedure_consumable_code_counters SET "lastNumber" = :value,'
             ' "updatedAt" = now() WHERE id = :id'), {"value": value, "id": counter_id})


def next_code(conn, tenant_id: str, scope: str) -> str:
    row = counter_row(conn, tenant_id, scope)
    value = (row[1] if row else 0) + 1
    if row:
        bump_counter(conn, row[0], value)
    else:
        insert(conn, "procedure_consumable_code_counters",
               {"tenantId": tenant_id, "scope": scope, "lastNumber": value})
    return f"{scope}-{value:06d}"

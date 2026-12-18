"""Integration settings SQL (PM-JAY and VINGS share one shape)."""

from sqlalchemy import text
from sqlalchemy.engine import Connection


def load_setting(conn: Connection, table: str, tenant_id: str, branch_id: str) -> dict | None:
    row = conn.execute(
        text(f"SELECT t.*, (SELECT name FROM branches b WHERE b.id = t.\"branchId\""
             f' AND b."deletedAt" IS NULL) AS "branchName" FROM {table} t'
             ' WHERE t."tenantId" = :tenant AND t."branchId" = :branch AND t."deletedAt" IS NULL'
             " LIMIT 1"), {"tenant": tenant_id, "branch": branch_id}).mappings().first()
    if row is None:
        return None
    return {k: str(v) if k in ("id", "tenantId", "branchId") else v for k, v in row.items()}


def save_setting(conn: Connection, table: str, existing: dict | None, values: dict, keys: dict,
          touched: bool = False) -> str:
    """repository.save: an unchanged row is not written."""
    if existing is None:
        row = {**keys, **values}
        names = ", ".join(f'"{n}"' for n in row)
        marks = ", ".join(f":{n}" for n in row)
        return str(conn.execute(
            text(f"INSERT INTO {table} ({names}) VALUES ({marks}) RETURNING id"), row).scalar_one())
    changed = {k: v for k, v in values.items() if existing[k] != v}
    if changed or touched:
        sets = "".join(f'"{n}" = :{n}, ' for n in changed)
        conn.execute(text(f'UPDATE {table} SET {sets}"updatedAt" = now() WHERE id = :id'),
                     {**changed, "id": existing["id"]})
    return existing["id"]

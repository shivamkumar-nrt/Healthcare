"""All SQL for pharmacy staff postings. Receives an open connection."""

from sqlalchemy import text
from sqlalchemy.engine import Connection


def postings(conn: Connection, tenant_id: str, user_id: str) -> list[str]:
    return [str(row) for row in conn.execute(text(
        'SELECT "pharmacyId" FROM pharmacy_user_locations WHERE "tenantId" = :t'
        ' AND "userId" = :u AND "deletedAt" IS NULL'), {"t": tenant_id, "u": user_id}).scalars()]


def branches_of(conn: Connection, tenant_id: str, pharmacy_ids: list[str]) -> list:
    return conn.execute(text(
        'SELECT "branchId" FROM pharmacy_locations WHERE "tenantId" = :t'
        ' AND id = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL'),
        {"t": tenant_id, "ids": pharmacy_ids}).scalars().all()


def clear_postings(conn: Connection, tenant_id: str, user_id: str) -> None:
    conn.execute(text(
        'DELETE FROM pharmacy_user_locations WHERE "tenantId" = :t AND "userId" = :u'),
        {"t": tenant_id, "u": user_id})


def add_posting(conn: Connection, tenant_id: str, user_id: str, pharmacy_id: str) -> None:
    conn.execute(text(
        'INSERT INTO pharmacy_user_locations ("tenantId", "userId", "pharmacyId")'
        " VALUES (:t, :u, :p)"), {"t": tenant_id, "u": user_id, "p": pharmacy_id})

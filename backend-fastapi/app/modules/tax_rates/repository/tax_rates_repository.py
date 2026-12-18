"""All SQL for tax rates. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.tax_rates.entity.tax_rates_entity import FOLLOWING_MASTERS, SELECT


def usage_ids(conn: Connection, tenant_id: str) -> list:
    """One id per item following a tax of this tenant."""
    union = " UNION ALL ".join(
        f'SELECT "{column}" AS id FROM "{table}" WHERE "{column}" IN'
        ' (SELECT id FROM tax_rates WHERE "tenantId" = :tenant)'
        + (' AND "deletedAt" IS NULL' if soft else "")
        for table, column, _rate, _treatment, _scoped, soft in FOLLOWING_MASTERS
    )
    return list(conn.execute(text(union), {"tenant": tenant_id}).scalars())


def find_by_id(conn: Connection, tenant_id: str, rate_id: str):
    return conn.execute(
        text(f"{SELECT} AND id = :id"), {"tenant": tenant_id, "id": rate_id}
    ).mappings().first()


def name_taken(conn: Connection, tenant_id: str, name: str, except_id=None) -> bool:
    query = f"{SELECT} AND LOWER(name) = LOWER(:name)"
    params = {"tenant": tenant_id, "name": name}
    if except_id:
        query += " AND id <> :except_id"
        params["except_id"] = except_id
    return bool(conn.execute(text(query + " LIMIT 1"), params).first())


def find_all(conn: Connection, tenant_id: str) -> list:
    return conn.execute(text(SELECT), {"tenant": tenant_id}).mappings().all()


def insert_defaults(conn: Connection, rows: list[dict]) -> None:
    conn.execute(
        text(
            'INSERT INTO tax_rates ("tenantId", name, "ratePercent", "isExempt")'
            " VALUES (:tenant, :name, :rate, :exempt) ON CONFLICT DO NOTHING"
        ),
        rows,
    )


def insert(conn: Connection, values: dict):
    return conn.execute(
        text(
            'INSERT INTO tax_rates ("tenantId", name, "ratePercent", "isExempt",'
            ' "isActive", description)'
            " VALUES (:tenant, :name, :rate, :exempt, :active, :description)"
            ' RETURNING id, name, "ratePercent", "isExempt", "isActive", description'
        ),
        values,
    ).mappings().one()


def update(conn: Connection, values: dict) -> None:
    conn.execute(
        text(
            'UPDATE tax_rates SET name = :name, "ratePercent" = :ratePercent,'
            ' "isExempt" = :isExempt, "isActive" = :isActive,'
            ' description = :description, "updatedAt" = now()'
            ' WHERE id = :id AND "tenantId" = :tenant'
        ),
        values,
    )


def update_following(conn: Connection, params: dict) -> None:
    """A new rate or exemption reaches every master following the tax."""
    for table, column, percent, treatment, scoped, _soft in FOLLOWING_MASTERS:
        sets = f'"{percent}" = :percent'
        if treatment:
            sets += f', "{treatment}" = :treatment'
        where = f'"{column}" = :id'
        if scoped:
            where += ' AND "tenantId" = :tenant'
        conn.execute(text(f'UPDATE "{table}" SET {sets} WHERE {where}'), params)


def delete(conn: Connection, tenant_id: str, rate_id: str) -> None:
    conn.execute(
        text('DELETE FROM tax_rates WHERE id = :id AND "tenantId" = :tenant'),
        {"id": rate_id, "tenant": tenant_id},
    )

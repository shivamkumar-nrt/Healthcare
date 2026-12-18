"""All SQL for the add-on catalogue and each clinic's add-ons."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.subscriptions.entity.subscriptions_entity import ADD_ON_ORDER as ORDER


def find(conn: Connection, column: str, value: str):
    return conn.execute(text(
        f'SELECT * FROM subscription_add_on_catalog WHERE {column} = :v AND "deletedAt" IS NULL'),
        {"v": value}).mappings().first()


def search_catalog(conn: Connection, where: list, params: dict):
    return conn.execute(text(
        f"SELECT * FROM subscription_add_on_catalog WHERE {' AND '.join(where)} {ORDER}"),
        params).mappings().all()


def slug_exists(conn: Connection, slug: str):
    return conn.execute(text('SELECT 1 FROM subscription_add_on_catalog WHERE slug = :s'
                             ' AND "deletedAt" IS NULL'), {"s": slug}).first()


def insert_item(conn: Connection, values: dict):
    columns = ", ".join(f'"{k}"' for k in values)
    binds = ", ".join(f":{k}" for k in values)
    return conn.execute(text(f"INSERT INTO subscription_add_on_catalog ({columns})"
                             f" VALUES ({binds}) RETURNING *"), values).mappings().one()


def update_item(conn: Connection, item_id, changed: dict) -> None:
    sets = ", ".join(f'"{k}" = :{k}' for k in changed)
    conn.execute(text(f'UPDATE subscription_add_on_catalog SET {sets}'
                      " WHERE id = :_id"), {**changed, "_id": item_id})


def subscription_tenant(conn: Connection, subscription_id: str):
    return conn.execute(text(
        'SELECT "tenantId" FROM subscriptions WHERE id = :id AND "deletedAt" IS NULL'),
        {"id": subscription_id}).scalar()


def all_catalog(conn: Connection):
    return conn.execute(text(
        f'SELECT * FROM subscription_add_on_catalog WHERE "deletedAt" IS NULL {ORDER}'
    )).mappings().all()


def tenant_add_ons(conn: Connection, tenant_id: str) -> dict:
    return {row["addOnId"]: row for row in conn.execute(text(
        'SELECT * FROM tenant_subscription_add_ons WHERE "tenantId" = :t'
        ' AND "deletedAt" IS NULL'), {"t": tenant_id}).mappings()}


def find_tenant_add_on(conn: Connection, tenant_id: str, add_on_id):
    return conn.execute(text(
        'SELECT * FROM tenant_subscription_add_ons WHERE "tenantId" = :t AND "addOnId" = :a'
        ' AND "deletedAt" IS NULL'), {"t": tenant_id, "a": add_on_id}).mappings().first()


def insert_tenant_add_on(conn: Connection, changes: dict):
    columns = ", ".join(f'"{k}"' for k in changes)
    binds = ", ".join(f":{k}" for k in changes)
    return conn.execute(text(f"INSERT INTO tenant_subscription_add_ons ({columns})"
                             f" VALUES ({binds}) RETURNING id"), changes).scalar_one()


def update_tenant_add_on(conn: Connection, row_id, changed: dict) -> None:
    sets = ", ".join(f'"{k}" = :{k}' for k in changed)
    conn.execute(text(f"UPDATE tenant_subscription_add_ons SET {sets}"
                      ' WHERE id = :_id'), {**changed, "_id": row_id})

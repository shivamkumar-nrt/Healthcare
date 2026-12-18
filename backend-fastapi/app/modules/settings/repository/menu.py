"""All SQL for settings/menu-visibility. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection


def list_roles(conn: Connection, tenant_id: str) -> list:
    return conn.execute(
        text('SELECT id, name, scope FROM roles WHERE "tenantId" = :t'
             ' AND "deletedAt" IS NULL ORDER BY name'), {"t": tenant_id}).all()


def live_role_ids(conn: Connection, ids: list, tenant_id: str) -> list:
    return conn.execute(
        text('SELECT CAST(id AS text) FROM roles WHERE CAST(id AS text) = ANY(:ids)'
             ' AND "tenantId" = :t AND "deletedAt" IS NULL'),
        {"ids": ids, "t": tenant_id}).scalars().all()


def role_name(conn: Connection, role_id: str, tenant_id: str):
    return conn.execute(
        text('SELECT name FROM roles WHERE id = :i AND "tenantId" = :t'
             ' AND "deletedAt" IS NULL'), {"i": role_id, "t": tenant_id}).scalar()


def user_role_id(conn: Connection, user_id: str, tenant_id: str):
    return conn.execute(
        text('SELECT "roleId" FROM users WHERE id = :u AND "tenantId" = :t'
             ' AND "deletedAt" IS NULL'), {"u": user_id, "t": tenant_id}).scalar()

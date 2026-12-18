"""All SQL for settings/appearance. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection


def count_in_clinic(conn: Connection, table: str, ids: list, tenant_id: str) -> int:
    return conn.execute(
        text(f'SELECT count(*) FROM {table} WHERE id = ANY(CAST(:ids AS uuid[]))'
             ' AND "tenantId" = :t AND "deletedAt" IS NULL'),
        {"ids": ids, "t": tenant_id}).scalar_one()


def font_scale(conn: Connection, user_id: str):
    return conn.execute(
        text('SELECT "fontScale" FROM user_appearance_preferences WHERE "userId" = :u'
             ' AND "deletedAt" IS NULL'), {"u": user_id}).scalar()


def preference_row(conn: Connection, user_id: str):
    return conn.execute(
        text('SELECT * FROM user_appearance_preferences WHERE "userId" = :u'
             ' AND "deletedAt" IS NULL'), {"u": user_id}).mappings().first()

"""All SQL for settings/payment-gateway. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.settings.entity.payment import TABLE


def oldest_row(conn: Connection):
    return conn.execute(
        text(f'SELECT * FROM {TABLE} WHERE "deletedAt" IS NULL ORDER BY "createdAt" LIMIT 1')
    ).mappings().first()

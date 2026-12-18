"""All SQL for settings/notifications webhook deliveries. Receives an open connection."""

from sqlalchemy import text
from sqlalchemy.engine import Connection


def recent_deliveries(conn: Connection, tenant_id: str) -> list:
    return conn.execute(text(
        'SELECT * FROM notification_webhook_deliveries WHERE "tenantId" = :t'
        ' AND "deletedAt" IS NULL ORDER BY "createdAt" DESC LIMIT 25'),
        {"t": tenant_id}).mappings().all()


def find_delivery(conn: Connection, delivery_id: str, tenant_id: str):
    return conn.execute(text(
        'SELECT * FROM notification_webhook_deliveries WHERE id = :i AND "tenantId" = :t'
        ' AND "deletedAt" IS NULL'), {"i": delivery_id, "t": tenant_id}).mappings().first()


def requeue_delivery(conn: Connection, delivery_id):
    return conn.execute(text(
        "UPDATE notification_webhook_deliveries SET status = 'pending',"
        ' "nextAttemptAt" = LOCALTIMESTAMP, "responseStatus" = NULL,'
        ' "responseSnippet" = NULL, "errorSnippet" = NULL WHERE id = :i RETURNING *'),
        {"i": delivery_id}).mappings().one()

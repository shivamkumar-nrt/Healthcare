"""All SQL for communication templates and logs. Receives an open connection."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import paginate
from app.modules.communication.entity.communication_entity import LOGS, LOGS_TABLE


def find_templates(conn: Connection, tenant_id, event: str | None = None) -> list:
    return conn.execute(text(
        'SELECT * FROM communication_templates WHERE "tenantId" = :t AND "deletedAt" IS NULL'
        + (' AND "eventId" = :e' if event else "")), {"t": tenant_id, "e": event}).mappings().all()


def lock_template(conn: Connection, tenant_id, event: str, channel: str, language: str):
    return conn.execute(text(
        'SELECT * FROM communication_templates WHERE "tenantId" = :t AND "eventId" = :e'
        ' AND channel = :c AND language = :l AND "deletedAt" IS NULL FOR UPDATE'),
        {"t": tenant_id, "e": event, "c": channel, "l": language}).mappings().first()


def find_active_template(conn: Connection, tenant_id, event: str, channel: str, language: str):
    return conn.execute(text(
        'SELECT * FROM communication_templates WHERE "tenantId" = :t AND "eventId" = :e'
        ' AND channel = :c AND language = :l AND "isActive" AND "deletedAt" IS NULL'),
        {"t": tenant_id, "e": event, "c": channel, "l": language}).mappings().first()


def paginate_logs(conn: Connection, query: dict, where: list, params: dict):
    return paginate(
        conn, query, LOGS, select="*", source=LOGS_TABLE, where=where, params=params)


def status_counts(conn: Connection, tenant_id, since) -> dict:
    return dict(conn.execute(text(
        'SELECT status, COUNT(*) FROM communication_logs WHERE "tenantId" = :t'
        ' AND "createdAt" >= :since GROUP BY status'),
        {"t": tenant_id, "since": since}).all())


def insert_log(conn: Connection, values: dict) -> None:
    conn.execute(text(
        'INSERT INTO communication_logs ("tenantId", "eventId", channel, status, reason,'
        ' "recipientMasked", "templateSource", "deliveryMode", "entityType", "entityId",'
        " source) VALUES (:t, :e, :c, :s, :r, :m, :src, :mode, :et, :ei, :origin)"), values)


def insert_push_skipped_log(conn: Connection, values: dict) -> None:
    conn.execute(text(
        'INSERT INTO communication_logs ("tenantId", "eventId", channel, status,'
        ' reason, "templateSource", "entityType", "entityId", source) VALUES'
        " (:t, :e, 'push', 'SKIPPED', 'missing_push_recipient', 'none', :et, :ei,"
        " :src)"), values)

"""All SQL for patient notifications. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import paginate
from app.modules.patient_portal_notifications.entity.patient_portal_notifications_entity import (
    MINE, PAGINATION, SELECT, SOURCE)


def patient_exists(conn: Connection, patient_id: str):
    return conn.execute(text('SELECT 1 FROM patients WHERE id = :id AND "deletedAt" IS NULL'),
                        {"id": patient_id}).first()


def linked_tenants(conn: Connection, patient_id: str) -> list:
    return list(conn.execute(
        text('SELECT "tenantId" FROM patient_tenant_links WHERE "patientId" = :p'
             ' AND "deletedAt" IS NULL'), {"p": patient_id}).scalars())


def paginate_mine(conn: Connection, query: dict, params: dict):
    return paginate(conn, query, PAGINATION, select=SELECT, source=SOURCE,
                    where=[MINE], params=params)


def find_mine(conn: Connection, patient_id: str, tenants: list, notification_id: str):
    return conn.execute(
        text(f"SELECT {SELECT} FROM {SOURCE} WHERE {MINE} AND n.id = :id"),
        {"p": patient_id, "tenants": tenants, "id": notification_id}).mappings().first()


def mark_read(conn: Connection, notification_id, at) -> None:
    conn.execute(
        text('UPDATE patient_notifications SET "readAt" = :at, "updatedAt" = now()'
             " WHERE id = :id"), {"at": at, "id": notification_id})


def mark_all_read(conn: Connection, patient_id: str, tenants: list, at) -> int:
    return conn.execute(
        # Removed notices are marked too, as NestJS's update query does.
        text('UPDATE patient_notifications SET "readAt" = :at, "updatedAt" = now()'
             ' WHERE "patientId" = :p AND "tenantId" = ANY(CAST(:tenants AS uuid[]))'
             ' AND "readAt" IS NULL'),
        {"at": at, "p": patient_id, "tenants": tenants}).rowcount


def soft_delete(conn: Connection, notification_id) -> None:
    conn.execute(
        text('UPDATE patient_notifications SET "deletedAt" = now(), "updatedAt" = now()'
             " WHERE id = :id"), {"id": notification_id})

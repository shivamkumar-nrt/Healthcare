"""All SQL for support tickets. Receives an open connection; owns no transactions."""

import json

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import paginate
from app.modules.support.entity.support_entity import PAGINATION, PATIENT_PAGINATION, PATIENT_VIEW, STAFF_VIEW


def find(conn: Connection, ticket_id: str, view, where: str = "", params: dict | None = None):
    return conn.execute(text(
        f'SELECT {view[0]} FROM {view[1]} WHERE t.id = :id AND t."deletedAt" IS NULL{where}'),
        {"id": ticket_id, **(params or {})}).mappings().first()


def count_messages(conn: Connection, ticket_id, tenant_id) -> int:
    return conn.execute(text(
        'SELECT count(*) FROM support_ticket_messages WHERE "ticketId" = :i AND "tenantId" = :t'
        ' AND "deletedAt" IS NULL'), {"i": ticket_id, "t": tenant_id}).scalar_one()


def paginate_tickets(conn: Connection, view, query: dict, where: list[str], params: dict):
    return paginate(
        conn, query, PAGINATION, select=view[0], source=view[1],
        where=[*where, 't."deletedAt" IS NULL'], params=params)


def export_rows(conn: Connection, tenant_id):
    return conn.execute(text(
        f"SELECT {STAFF_VIEW[0]} FROM {STAFF_VIEW[1]} WHERE t.\"tenantId\" = :t"
        " AND t.\"requesterType\" = 'staff' AND t.\"deletedAt\" IS NULL"
        ' ORDER BY t."updatedAt" DESC LIMIT 1000'), {"t": tenant_id}).mappings().all()


def messages_of(conn: Connection, scope: dict):
    return conn.execute(text(
        'SELECT id, message, "isInternal", "authorUserId", "authorPatientId", "authorName",'
        ' "authorEmail", "createdAt" FROM support_ticket_messages WHERE "ticketId" = :i'
        ' AND "tenantId" = :t AND "deletedAt" IS NULL ORDER BY "createdAt"'), scope
    ).mappings().all()


def events_of(conn: Connection, scope: dict):
    return conn.execute(text(
        'SELECT id, "eventType", "actorUserId", "actorName", metadata, "createdAt"'
        ' FROM support_ticket_events WHERE "ticketId" = :i AND "tenantId" = :t'
        ' AND "deletedAt" IS NULL ORDER BY "createdAt"'), scope).mappings().all()


def attachments_of(conn: Connection, message_ids: list[str], tenant_id):
    return conn.execute(text(
        'SELECT id, "messageId", "fileName", "fileUrl", "mimeType", size, "createdAt"'
        ' FROM support_ticket_attachments WHERE "messageId" = ANY(CAST(:m AS uuid[]))'
        ' AND "tenantId" = :t AND "deletedAt" IS NULL ORDER BY "createdAt"'),
        {"m": message_ids, "t": tenant_id}).mappings()


def insert(conn: Connection, table: str, values: dict):
    names = ", ".join(f'"{c}"' for c in values)
    marks = ", ".join(f"CAST(:{c} AS jsonb)" if c == "metadata" else f":{c}" for c in values)
    values = {k: json.dumps(v) if k == "metadata" else v for k, v in values.items()}
    return conn.execute(text(
        f'INSERT INTO {table} ({names}) VALUES ({marks}) RETURNING id, "createdAt"'),
        values).mappings().one()


def tenant_status(conn: Connection, tenant_id):
    return conn.execute(text(
        'SELECT status::text FROM tenants WHERE id = :id AND "deletedAt" IS NULL'),
        {"id": tenant_id}).scalar()


def save(conn: Connection, ticket_id, values: dict) -> None:
    """save() writes changed columns only and leaves updatedAt alone."""
    if values:
        sets = ", ".join(f'"{c}" = :{c}' for c in values)
        conn.execute(text(f"UPDATE support_tickets SET {sets} WHERE id = :id"),
                     {**values, "id": ticket_id})


def clinic_recipients(conn: Connection, tenant_id: str, requester: str | None) -> list[str]:
    return [str(v) for v in conn.execute(text(
        'SELECT DISTINCT u.id FROM users u LEFT JOIN roles r ON r.id = u."roleId"'
        ' AND r."deletedAt" IS NULL LEFT JOIN role_permissions rp ON rp."roleId" = r.id'
        ' LEFT JOIN permissions p ON p.id = rp."permissionId" AND p."deletedAt" IS NULL'
        ' WHERE u."tenantId" = :t AND u."userType" = \'TENANT\' AND u."isActive"'
        ' AND u."deletedAt" IS NULL AND (p.slug = \'tenant:support_ticket:update\''
        " OR u.id = CAST(:requester AS uuid))"),
        {"t": tenant_id, "requester": requester}).scalars()]


def patient_notification_id(conn: Connection, scope: dict):
    return conn.execute(text(
        'SELECT id FROM patient_notifications WHERE "patientId" = :patientId AND "tenantId"'
        ' = :tenantId AND "entityType" = :entityType AND "entityId" = :entityId'
        ' AND "deletedAt" IS NULL ORDER BY "createdAt" DESC LIMIT 1'), scope).scalar()


def update_patient_notification(conn: Connection, note: dict, notification_id) -> None:
    sets = ", ".join(f'"{c}" = :{c}' for c in note)
    differs = " OR ".join(f'"{c}" IS DISTINCT FROM :{c}' for c in note)
    conn.execute(text(f"UPDATE patient_notifications SET {sets} WHERE id = :id"
                      f" AND ({differs})"), {**note, "id": notification_id})


def visible_messages(conn: Connection, ticket_id):
    return conn.execute(text(
        'SELECT id, message, "authorPatientId", "createdAt" FROM support_ticket_messages'
        ' WHERE "ticketId" = :i AND NOT "isInternal" AND "deletedAt" IS NULL'
        ' ORDER BY "createdAt"'), {"i": ticket_id}).mappings()


def paginate_patient(conn: Connection, query: dict, patient_id: str):
    return paginate(
        conn, query, PATIENT_PAGINATION, select=PATIENT_VIEW[0], source=PATIENT_VIEW[1],
        where=['t."requesterType" = \'patient\'', 't."requesterPatientId" = :patient',
               't."deletedAt" IS NULL'], params={"patient": patient_id})


def patient_clinics(conn: Connection, patient_id: str):
    return conn.execute(text(
        "SELECT t.id, t.slug FROM patient_tenant_links l JOIN tenants t ON t.id = l.\"tenantId\""
        ' AND t."deletedAt" IS NULL WHERE l."patientId" = :p AND l."deletedAt" IS NULL'
        " AND t.status = 'active' ORDER BY l.\"createdAt\" DESC"), {"p": patient_id}).all()


def patient_profile(conn: Connection, patient_id: str):
    return conn.execute(text(
        'SELECT "fullName", email FROM patients WHERE id = :id AND "deletedAt" IS NULL'),
        {"id": patient_id}).mappings().first()

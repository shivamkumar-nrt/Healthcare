"""All SQL for settings/calling meetings. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection


def find_meeting(conn: Connection, appointment_id, tenant_id):
    return conn.execute(text(
        'SELECT * FROM appointment_meetings WHERE "appointmentId" = :a AND "tenantId" = :t'
        ' AND "deletedAt" IS NULL'), {"a": appointment_id, "t": tenant_id}).mappings().first()


def find_appointment(conn: Connection, appointment_id, tenant_id):
    return conn.execute(text(
        'SELECT * FROM appointments WHERE id = :i AND "tenantId" = :t'
        ' AND "deletedAt" IS NULL'), {"i": appointment_id, "t": tenant_id}).mappings().first()


def appointment_exists(conn: Connection, appointment_id, tenant_id):
    return conn.execute(text(
        'SELECT 1 FROM appointments WHERE id = :i AND "tenantId" = :t'
        ' AND "deletedAt" IS NULL'), {"i": appointment_id, "t": tenant_id}).scalar()

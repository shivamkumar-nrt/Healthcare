"""SQL for the automatic reminders. Receives an open connection."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.communication.entity.communication_entity import BATCH_LIMIT


def due_appointments(conn: Connection) -> list[dict]:
    # Appointment date + start time are IST wall-clock; createdAt is UTC wall-clock.
    return [dict(r) for r in conn.execute(text(
        'SELECT a.id::text AS id, a."tenantId"::text AS "tenantId",'
        " to_char(a.\"appointmentDate\", 'YYYY-MM-DD') AS \"appointmentDate\","
        ' EXTRACT(EPOCH FROM ((a."appointmentDate" + a."startTime"::time)'
        " - (now() AT TIME ZONE 'Asia/Kolkata'))) / 60 AS \"minutesUntilStart\","
        " EXTRACT(EPOCH FROM ((now() AT TIME ZONE 'UTC') - a.\"createdAt\")) / 60"
        ' AS "minutesSinceBooked", EXISTS (SELECT 1 FROM appointment_prescriptions p'
        ' WHERE p."followUpAppointmentId" = a.id) AS "isFollowUp" FROM appointments a'
        ' WHERE a."deletedAt" IS NULL AND a."patientId" IS NOT NULL'
        " AND a.status IN ('scheduled', 'confirmed')"
        " AND a.\"startTime\" ~ '^[0-9]{1,2}:[0-9]{2}$'"
        ' AND (a."appointmentDate" + a."startTime"::time)'
        " BETWEEN (now() AT TIME ZONE 'Asia/Kolkata')"
        " AND (now() AT TIME ZONE 'Asia/Kolkata') + interval '24 hours 15 minutes'"
        f" ORDER BY 4 LIMIT {BATCH_LIMIT}")).mappings()]


def due_invoices(conn: Connection) -> list[dict]:
    return [dict(r) for r in conn.execute(text(
        'SELECT i.id::text AS id, i."tenantId"::text AS "tenantId",'
        " ((now() AT TIME ZONE 'Asia/Kolkata')::date - i.\"invoiceDate\"::date)"
        ' AS "daysOutstanding" FROM patient_invoices i WHERE i."deletedAt" IS NULL'
        " AND i.\"patientId\" IS NOT NULL AND i.status IN ('pending', 'partial')"
        ' AND i."amountDue" > 0 AND i."invoiceDate"::date'
        " BETWEEN (now() AT TIME ZONE 'Asia/Kolkata')::date - 30"
        " AND (now() AT TIME ZONE 'Asia/Kolkata')::date - 3"
        f' ORDER BY i."invoiceDate" LIMIT {BATCH_LIMIT}')).mappings()]


def claim(conn: Connection, tenant: str, event: str, entity_type: str, entity_id: str,
          key: str) -> bool:
    """True when this call claimed the reminder; False when it was already sent."""
    return conn.execute(text(
        'INSERT INTO communication_reminders ("tenantId", "eventId", "entityType",'
        ' "entityId", "reminderKey") VALUES (:t, :e, :et, :id, :k)'
        ' ON CONFLICT ON CONSTRAINT "UQ_communication_reminder" DO NOTHING RETURNING id'),
        {"t": tenant, "e": event, "et": entity_type, "id": entity_id, "k": key}
    ).first() is not None

"""SQL for the public doctor pages and the website contact form."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.core.public_branch import PUBLIC_BRANCH_TYPES
from app.modules.patient_portal_public.entity.patient_portal_public_entity import DOCTORS


def doctors(conn: Connection, tenant_id: str):
    return conn.execute(text(DOCTORS + ' ORDER BY p."firstName", p."lastName"'),
                        {"t": tenant_id}).mappings().all()


def public_branches(conn: Connection, tenant_id: str):
    return conn.execute(
        text('SELECT * FROM branches WHERE "tenantId" = :t AND "isActive" = true'
             ' AND type = ANY(CAST(:types AS text[])) AND "hostBranchId" IS NULL'
             ' AND "deletedAt" IS NULL ORDER BY "isPrimary" DESC, name ASC'),
        {"t": tenant_id, "types": list(PUBLIC_BRANCH_TYPES)}).mappings().all()


def doctor(conn: Connection, tenant_id: str, doctor_id: str):
    return conn.execute(text(DOCTORS + " AND u.id = :id"),
                        {"t": tenant_id, "id": doctor_id}).mappings().first()


def doctor_sessions(conn: Connection, tenant_id: str, doctor_id: str):
    return conn.execute(
        text('SELECT ss.id::text AS id, ss.day::text AS day, ss."startTime"::text AS "startTime",'
             ' ss."endTime"::text AS "endTime", ss.type::text AS type, ss."slotDuration",'
             ' ss."maxPatientsPerSlot" FROM schedules s JOIN schedule_sessions ss'
             ' ON ss."scheduleId" = s.id AND ss."deletedAt" IS NULL'
             " AND ss.status::text = 'active'"
             ' WHERE s."tenantId" = :t AND s."doctorId" = :d AND s."isArchived" = false'
             ' AND s."deletedAt" IS NULL'),
        {"t": tenant_id, "d": doctor_id}).mappings().all()


def insert_enquiry(conn: Connection, tenant_id: str, values: dict) -> str:
    return str(conn.execute(
        text('INSERT INTO website_contact_enquiries ("tenantId", name, email, phone,'
             ' subject, message, "telecrmSyncStatus") VALUES (:t, :name, :email, :phone,'
             " :subject, :message, 'not_configured') RETURNING id"),
        {"t": tenant_id, **values}).scalar_one())


def record_sync(conn: Connection, enquiry_id: str, sync: dict) -> None:
    conn.execute(
        text('UPDATE website_contact_enquiries SET "telecrmSyncStatus" = :status,'
             ' "telecrmSyncError" = :error, "telecrmQueuedAt" = :queuedAt,'
             ' "updatedAt" = now() WHERE id = :id AND ("telecrmSyncStatus",'
             ' "telecrmSyncError", "telecrmQueuedAt") IS DISTINCT FROM'
             " (:status, :error, :queuedAt)"), {**sync, "id": enquiry_id})

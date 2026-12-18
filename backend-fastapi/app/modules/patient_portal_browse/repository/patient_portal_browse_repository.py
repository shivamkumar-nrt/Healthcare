"""All SQL for the patient portal clinic and doctor browse lists."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.appointments.entity.appointments_entity import DOCTOR_ROLE_SQL
def clinic_doctor_rows(conn: Connection, tenant_ids: list[str]) -> tuple[list, set]:
    """The doctors of these clinics, and the ids of those with an active teleconsultation."""
    params = {"tenants": tenant_ids}
    rows = conn.execute(
        text('SELECT u.id::text AS id, u.email, u."tenantId"::text AS tenant, p."firstName",'
             ' p."lastName", p.specialization, p.department, p."consultationFee", p.experience,'
             ' p.language, r.name AS role FROM users u'
             ' LEFT JOIN user_profiles p ON p."userId" = u.id AND p."deletedAt" IS NULL'
             ' LEFT JOIN roles r ON r.id = u."roleId" AND r."deletedAt" IS NULL'
             ' WHERE u."tenantId" = ANY(CAST(:tenants AS uuid[])) AND u."userType" = \'TENANT\''
             ' AND u."isActive" = true AND u."deletedAt" IS NULL'
             " AND (LOWER(COALESCE(r.name, '')) LIKE '%doctor%'"
             " OR LOWER(COALESCE(p.designation, '')) LIKE '%doctor%'"
             " OR COALESCE(p.specialization, '') <> '')"
             ' ORDER BY p."firstName", p."lastName"'), params).mappings().all()
    online = set(conn.execute(
        text('SELECT s."doctorId"::text FROM schedules s JOIN schedule_sessions ss'
             ' ON ss."scheduleId" = s.id AND ss."deletedAt" IS NULL'
             ' WHERE s."tenantId" = ANY(CAST(:tenants AS uuid[])) AND s."isArchived" = false'
             ' AND s."deletedAt" IS NULL AND ss.status::text = \'active\''
             " AND ss.type::text = 'Teleconsultation'"), params).scalars())
    return rows, online


def bookable_tenants(conn: Connection):
    rows = conn.execute(
        text('SELECT t.id::text AS id, t.name, t.slug FROM tenants t'
             ' WHERE t."deletedAt" IS NULL AND t.status::text = \'active\''
             " AND LOWER(t.type::text) <> 'admin' AND LOWER(t.slug) <> 'admin'"
             ' AND EXISTS (SELECT 1 FROM users u'
             ' JOIN roles r ON r.id = u."roleId" AND r."deletedAt" IS NULL'
             ' JOIN schedules s ON s."tenantId" = t.id AND s."doctorId" = u.id'
             ' AND s."isArchived" = false AND s."deletedAt" IS NULL'
             ' JOIN schedule_sessions ss ON ss."scheduleId" = s.id AND ss."deletedAt" IS NULL'
             " AND ss.status::text = 'active'"
             ' WHERE u."tenantId" = t.id AND u."userType" = \'TENANT\' AND u."isActive" = true'
             f' AND u."deletedAt" IS NULL AND {DOCTOR_ROLE_SQL}) ORDER BY t.name')).mappings()
    return rows

"""SQL for the booking lists shared by the public and the signed-in portal routes."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.patient_portal_public.entity.patient_portal_public_entity import PROCEDURE, PROCEDURES
from app.modules.procedure_packages.service.procedure_packages_service import SCOPED, SELECT, SOURCE


def tenant_by(conn: Connection, column: str, value: str):
    return conn.execute(
        text("SELECT id::text AS id, slug, name, status::text AS status, type::text AS type"
             f' FROM tenants WHERE {column} = :v AND "deletedAt" IS NULL'),
        {"v": value}).mappings().first()


def doctor_sittings(conn: Connection, tenant_id: str):
    return conn.execute(
        text('SELECT s."doctorId"::text AS doctor, s."branchId"::text AS branch,'
             ' s."departmentId"::text AS department, b.name AS branch_name,'
             ' d.name AS department_name, ss.type::text AS type'
             ' FROM schedules s JOIN schedule_sessions ss ON ss."scheduleId" = s.id'
             ' AND ss."deletedAt" IS NULL AND ss.status::text = \'active\''
             ' LEFT JOIN branches b ON b.id = s."branchId" AND b."deletedAt" IS NULL'
             ' LEFT JOIN departments d ON d.id = s."departmentId" AND d."deletedAt" IS NULL'
             ' WHERE s."tenantId" = :t AND s."isArchived" = false AND s."deletedAt" IS NULL'),
        {"t": tenant_id}).mappings().all()


def consultation_types(conn: Connection, tenant_id: str, doctor_ids: list):
    return conn.execute(
        text('SELECT id, "userId"::text AS doctor, name, duration, "durationUnit"::text AS'
             ' "durationUnit", amount FROM staff_consultation_types WHERE "tenantId" = :t'
             ' AND "userId" = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL'
             ' ORDER BY "sortOrder"'),
        {"t": tenant_id, "ids": doctor_ids}).mappings()


def online_procedures(conn: Connection, tenant_id: str):
    return conn.execute(
        text(f'SELECT {PROCEDURE} FROM {PROCEDURES} WHERE p."tenantId" = :t'
             ' AND p."isActive" = true AND p."isOnlineBookable" = true'
             ' AND p."bookingPath"::text = \'direct\' AND p."deletedAt" IS NULL ORDER BY p.name'),
        {"t": tenant_id}).mappings().all()


def active_packages(conn: Connection, tenant_id: str):
    return conn.execute(
        text(f'SELECT {SELECT} FROM {SOURCE} WHERE {SCOPED} AND k."isActive" = true'
             " ORDER BY k.name"), {"tenant": tenant_id}).mappings().all()


def catalogue(conn: Connection, tenant_id: str, procedure_ids: list):
    return conn.execute(
        text(f'SELECT {PROCEDURE} FROM {PROCEDURES} WHERE p."tenantId" = :t'
             ' AND p.id = ANY(CAST(:ids AS uuid[])) AND p."isActive" = true'
             ' AND p."deletedAt" IS NULL'), {"t": tenant_id, "ids": procedure_ids}).mappings()

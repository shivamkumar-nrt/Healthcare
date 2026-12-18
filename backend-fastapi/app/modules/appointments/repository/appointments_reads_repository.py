"""SQL for the appointment list, queue, dashboard and single-appointment reads."""

from app.common.pipes.pagination import paginate
from app.modules.appointments.repository import appointments_repository as db
from app.modules.appointments.entity.appointments_entity import LINKED_PATIENT, LIST, LIST_SOURCE, OPD_VISIT_TYPES


def page_ids(conn, query: dict, where: list, params: dict):
    return paginate(conn, query, LIST, select="a.id", source=LIST_SOURCE, where=where,
                    params=params)


def day_ids(conn, tenant_id: str, where: str, order: str, params: dict) -> list[dict]:
    return db.rows(
        conn, f"SELECT a.id FROM appointments a {LINKED_PATIENT}"
              ' WHERE a."tenantId" = :tenant AND a."deletedAt" IS NULL AND a."visitType"::text IN :opd'
              f"{where} ORDER BY {order}",
        {**params, "tenant": tenant_id, "opd": list(OPD_VISIT_TYPES)})


def follow_ups_due(conn, tenant_id: str, day: str, follow_where: str, follow_params: dict):
    return db.one(
        conn, "SELECT count(*) AS n FROM appointment_prescriptions pr"
              ' LEFT JOIN appointments a ON a.id = pr."appointmentId" AND a."deletedAt" IS NULL'
              ' WHERE pr."tenantId" = :tenant AND pr."deletedAt" IS NULL'
              ' AND pr."followUpDate" IS NOT NULL AND pr."followUpDate" <= :day'
              ' AND (pr."followUpStatus" IS NULL OR pr."followUpStatus"::text IN'
              f" ('scheduled', 'rescheduled')){follow_where}", follow_params)["n"]


def appointment_log(conn, tenant_id: str, appointment_id: str) -> list[dict]:
    return db.rows(
        conn, 'SELECT * FROM activity_logs WHERE "tenantId" = :tenant'
              " AND \"entityType\" = 'appointment' AND \"entityId\" = :id ORDER BY \"createdAt\"",
        {"tenant": tenant_id, "id": appointment_id})


def service_lines(conn, tenant_id: str, appointment_id: str) -> list[dict]:
    return db.rows(
        conn, 'SELECT * FROM appointment_services WHERE "appointmentId" = :id'
              ' AND "tenantId" = :tenant AND "deletedAt" IS NULL'
              ' ORDER BY "sortOrder", "createdAt"',
        {"id": appointment_id, "tenant": tenant_id})


def visible_doctor_note(conn, tenant_id: str, appointment_id: str, viewer: str,
                        shared: str) -> dict | None:
    return db.one(
        conn, 'SELECT * FROM appointment_doctor_notes WHERE "tenantId" = :tenant'
              ' AND "appointmentId" = :id AND "deletedAt" IS NULL AND ("authorUserId" = :viewer'
              ' OR "sharedWithUserIds" @> CAST(:shared AS jsonb))'
              ' ORDER BY "updatedAt" DESC LIMIT 1',
        {"tenant": tenant_id, "id": appointment_id, "viewer": viewer, "shared": shared})


def tenant_user(conn, tenant_id: str, user_id: str) -> dict | None:
    return db.one(conn, 'SELECT id FROM users WHERE id = :id AND "tenantId" = :tenant'
                        ' AND "userType" = \'TENANT\' AND "deletedAt" IS NULL',
                  {"id": user_id, "tenant": tenant_id})


def search_patients(conn, tenant_id: str, search: str, limit: int) -> list[dict]:
    params = {"tenant": tenant_id, "limit": limit}
    where = ""
    if search:
        params["search"] = f"%{search}%"
        where = (' AND (LOWER(p."fullName") LIKE :search OR LOWER(p."patientNumber") LIKE :search'
                 " OR LOWER(COALESCE(p.phone, '')) LIKE :search"
                 " OR LOWER(COALESCE(p.email, '')) LIKE :search)")
    return db.rows(
        conn, 'SELECT p.id, p."patientNumber", p."fullName", p.phone, p.email FROM patients p'
              ' JOIN patient_tenant_links l ON l."patientId" = p.id AND l."tenantId" = :tenant'
              f' AND l."deletedAt" IS NULL WHERE p."deletedAt" IS NULL{where}'
              ' ORDER BY p."fullName" LIMIT :limit', params)

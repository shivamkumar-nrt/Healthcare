"""SQL for the patient journey: history around a consultation, linked procedures, follow-ups."""

from app.common.pipes.pagination import paginate
from app.modules.appointments.repository import appointments_repository as db


def lab_order_names(conn, tenant_id: str, ids: list[str]) -> list[dict]:
    return db.rows(
        conn, 'SELECT o."consultationId" AS visit, i."testName" AS name FROM lab_orders o'
              ' JOIN lab_order_items i ON i."orderId" = o.id'
              ' WHERE o."tenantId" = :tenant AND o."consultationId" IN :ids'
              ' ORDER BY o."orderDate" DESC, o."createdAt" DESC, i.id',
        {"tenant": tenant_id, "ids": ids})


def related_ids(conn, tenant_id: str, patient_id: str, exclude: str) -> list[dict]:
    return db.rows(
        conn, 'SELECT id FROM appointments WHERE "tenantId" = :tenant AND "patientId" = :patient'
              ' AND id != :id AND "deletedAt" IS NULL'
              ' ORDER BY "appointmentDate" DESC, "startTime" DESC, "createdAt" DESC',
        {"tenant": tenant_id, "patient": patient_id, "id": exclude})


def page(conn, query, config, select, source, where, params):
    return paginate(conn, query, config, select=select, source=source, where=where,
                    params=params)


def doctor_stats(conn, params: dict, ids: list) -> list[dict]:
    return db.rows(
        conn, 'SELECT a."doctorId", COUNT(a.id) AS visits,'
              ' MIN(a."appointmentDate") AS first, MAX(a."appointmentDate") AS last,'
              " ARRAY_AGG(DISTINCT d.name) AS departments,"
              " ARRAY_AGG(DISTINCT b.name) AS branches FROM appointments a"
              ' LEFT JOIN departments d ON d.id = a."departmentId" AND d."deletedAt" IS NULL'
              ' LEFT JOIN branches b ON b.id = a."branchId" AND b."deletedAt" IS NULL'
              ' WHERE a."tenantId" = :tenant AND a."patientId" = :patient'
              ' AND a."deletedAt" IS NULL AND a."doctorId" IN :ids'
              " AND a.status::text IN ('in_consultation', 'completed')"
              ' GROUP BY a."doctorId"', {**params, "ids": ids})


def doctor_notes(conn, tenant_id: str, ids: list[str]) -> list[dict]:
    return db.rows(
        conn, 'SELECT * FROM appointment_doctor_notes WHERE "tenantId" = :tenant'
              ' AND "appointmentId" IN :ids AND "deletedAt" IS NULL ORDER BY "updatedAt" DESC',
        {"tenant": tenant_id, "ids": ids})


def procedure_note_rows(conn, tenant_id: str, patient_id: str) -> list[dict]:
    return db.rows(
        conn, 'SELECT pr.*, a."appointmentDate" AS visit_date FROM appointment_prescriptions pr'
              ' LEFT JOIN appointments a ON a.id = pr."appointmentId" AND a."deletedAt" IS NULL'
              ' WHERE pr."tenantId" = :tenant AND pr."patientId" = :patient'
              ' AND pr."deletedAt" IS NULL ORDER BY a."appointmentDate" DESC, pr."updatedAt" DESC',
        {"tenant": tenant_id, "patient": patient_id})


def scheduled_cases(conn, where: str, params: dict) -> list[dict]:
    return db.rows(
        conn, 'SELECT * FROM procedure_scheduled_cases WHERE "tenantId" = :tenant'
              f' AND "deletedAt" IS NULL AND {where}'
              ' ORDER BY "scheduledDate", "scheduledTime", "createdAt"', params)


def procedure_bookings(conn, params: dict) -> list[dict]:
    return db.rows(
        conn, 'SELECT * FROM procedure_bookings WHERE "tenantId" = :tenant'
              ' AND "appointmentId" = :id AND "deletedAt" IS NULL'
              ' ORDER BY "scheduledDate", "scheduledTime", "createdAt"', params)


def follow_up_prescriptions(conn, scoped: str, params: dict) -> list[dict]:
    return db.rows(
        conn, "SELECT pr.* FROM appointment_prescriptions pr JOIN appointments a"
              ' ON a.id = pr."appointmentId" AND a."deletedAt" IS NULL'
              ' WHERE pr."tenantId" = :tenant AND pr."deletedAt" IS NULL'
              f' AND pr."followUpDate" IS NOT NULL{scoped}'
              ' ORDER BY pr."followUpDate", pr."updatedAt" DESC', params)

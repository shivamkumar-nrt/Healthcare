"""All SQL for the patient portal records. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.patient_portal_records.entity.patient_portal_records_entity import DOCTOR, columns


def lab_orders(conn: Connection, params: dict) -> list:
    """The patient's lab orders that are reported, or still in progress."""
    return conn.execute(text(
        'SELECT o.id, o.status::text AS status, o."orderDate"::text AS ordered,'
        ' o."reportReadyAt", o."reportSentAt", t.name AS clinic, u.id AS uid, u.email AS uemail,'
        ' p."firstName" AS ufirst, p."lastName" AS ulast FROM lab_orders o'
        ' LEFT JOIN tenants t ON t.id = o."tenantId" AND t."deletedAt" IS NULL'
        ' LEFT JOIN users u ON u.id = o."doctorId" AND u."deletedAt" IS NULL'
        ' LEFT JOIN user_profiles p ON p."userId" = u.id AND p."deletedAt" IS NULL'
        ' WHERE o."patientId" = :p AND o."tenantId" = ANY(CAST(:tenants AS uuid[]))'
        " AND o.status::text IN ('Report Ready', 'Report Sent', 'Delivered',"
        " 'Sample Collected', 'Processing')"
        ' ORDER BY o."reportReadyAt" DESC, o."orderDate" DESC'), params).mappings().all()


def lab_order_items(conn: Connection, order_ids: list) -> list:
    """Each order item with its verification time and whether any result is flagged."""
    return conn.execute(text(
            'SELECT i."orderId" AS order_id, i."verifiedAt", bool_or(lower(coalesce(r.flag::text,'
            " '')) <> 'normal') FILTER (WHERE r.id IS NOT NULL) AS abnormal FROM lab_order_items i"
            ' LEFT JOIN lab_result_entries r ON r."orderItemId" = i.id'
            ' WHERE i."orderId" = ANY(:ids) GROUP BY i.id'),
            {"ids": order_ids}).mappings().all()


def documents(conn: Connection, params: dict) -> list:
    """The patient's uploaded and outside-lab documents of the linked clinics."""
    return conn.execute(text(
            'SELECT d.id::text AS id, d."tenantId"::text AS tenant, d.title,'
            ' d."documentType"::text AS kind, d.source::text AS source, d."externalLabName",'
            ' d."createdAt", t.name AS clinic, f."storagePath", f."mimeType"'
            ' FROM patient_documents d'
            ' LEFT JOIN tenants t ON t.id = d."tenantId" AND t."deletedAt" IS NULL'
            ' LEFT JOIN file_manager_files f ON f.id = d."fileId" AND f."deletedAt" IS NULL'
            ' WHERE d."patientId" = :p AND d."tenantId" = ANY(CAST(:tenants AS uuid[]))'
            ' AND d."deletedAt" IS NULL ORDER BY d."createdAt" DESC'), params).mappings().all()


def tenant_name(conn: Connection, tenant_id: str):
    return conn.execute(text('SELECT name FROM tenants WHERE id = :t AND "deletedAt" IS NULL'),
                        {"t": tenant_id}).scalar()


def vitals(conn: Connection, params: dict) -> list:
    return conn.execute(text(
        'SELECT v.id::text AS id, v.bp, v.pulse, v.spo2, v.temp, v.weight, v.height, v.notes,'
        ' v."createdAt", a."appointmentDate"::text AS day, a.reason, a.notes AS "visitNotes",'
        ' t.name AS clinic,' + columns("u") + ' FROM appointment_vitals v'
        ' LEFT JOIN appointments a ON a.id = v."appointmentId" AND a."deletedAt" IS NULL'
        ' LEFT JOIN tenants t ON t.id = a."tenantId" AND t."deletedAt" IS NULL'
        + DOCTOR.format("u", 'a."doctorId"') +
        ' WHERE v."patientId" = :p AND v."tenantId" = ANY(CAST(:tenants AS uuid[]))'
        ' AND v."deletedAt" IS NULL ORDER BY a."appointmentDate" DESC, v."createdAt" DESC'),
        params).mappings().all()


def prescriptions(conn: Connection, params: dict) -> list:
    """Signed ones only: a draft is the doctor's working copy, not the patient's to read."""
    return conn.execute(text(
        'SELECT r.id::text AS id, r."tenantId"::text AS tenant, r.diagnosis, r."additionalNotes",'
        ' r.advice, r."prescribedAt", r."createdAt", a."appointmentDate"::text AS day, a.reason,'
        ' a.notes AS "visitNotes", t.name AS clinic, d.name AS department,' + columns("u") + ','
        + columns("au") + ' FROM appointment_prescriptions r'
        ' JOIN appointments a ON a.id = r."appointmentId" AND a."deletedAt" IS NULL'
        ' LEFT JOIN tenants t ON t.id = a."tenantId" AND t."deletedAt" IS NULL'
        ' LEFT JOIN departments d ON d.id = a."departmentId" AND d."deletedAt" IS NULL'
        + DOCTOR.format("au", 'a."doctorId"') + DOCTOR.format("u", 'r."doctorId"') +
        ' WHERE r."patientId" = :p AND r."tenantId" = ANY(CAST(:tenants AS uuid[]))'
        ' AND r."deletedAt" IS NULL AND a."prescriptionStatus"::text IN'
        " ('prescribed', 'dispensed')"
        ' ORDER BY COALESCE(r."prescribedAt", r."createdAt") DESC'), params).mappings().all()


def prescription_items(conn: Connection, prescription_ids: list) -> list:
    return conn.execute(text(
            'SELECT id::text AS id, "prescriptionId"::text AS prescription, medication, dosage,'
            ' frequency, duration, "startFrom" FROM appointment_prescription_items'
            ' WHERE "prescriptionId" = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL'
            ' ORDER BY "sortOrder"'), {"ids": prescription_ids}).mappings().all()

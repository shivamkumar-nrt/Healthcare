"""SQL for the patient detail's clinical history."""

from sqlalchemy import text
from sqlalchemy.engine import Connection


def clinic_timezone(conn: Connection, tenant_id: str):
    return conn.execute(
        text('SELECT timezone FROM branding_settings WHERE "tenantId" = :t AND "deletedAt" IS NULL'),
        {"t": tenant_id},
    ).scalar()


def _rows(conn: Connection, sql: str, **params) -> list:
    return conn.execute(text(sql), params).mappings().all()


def appointments(conn: Connection, **who) -> list:
    return _rows(
        conn,
        'SELECT a.id, a.status, a."appointmentDate"::text AS date, a."startTime", a."visitType",'
        ' a.reason, a.notes, b.name AS "branchName", prof.id AS "profileId",'
        ' prof."firstName", prof."lastName",'
        ' rx.id AS "rxId", rx."followUpDate"::text AS "followUp",'
        ' v.id AS "vitalId", v.bp, v.pulse, v.temp, v.spo2, v.weight, v.height,'
        ' v."respiratoryRate", v."painScore", rec."firstName" AS "recFirst",'
        ' rec."lastName" AS "recLast"'
        " FROM appointments a"
        ' LEFT JOIN users d ON d.id = a."doctorId" AND d."deletedAt" IS NULL'
        ' LEFT JOIN user_profiles prof ON prof."userId" = d.id AND prof."deletedAt" IS NULL'
        ' LEFT JOIN branches b ON b.id = a."branchId" AND b."deletedAt" IS NULL'
        " LEFT JOIN appointment_prescriptions rx"
        ' ON rx."appointmentId" = a.id AND rx."deletedAt" IS NULL'
        " LEFT JOIN appointment_vitals v"
        ' ON v."appointmentId" = a.id AND v."deletedAt" IS NULL'
        ' LEFT JOIN users ru ON ru.id = v."recordedByUserId" AND ru."deletedAt" IS NULL'
        ' LEFT JOIN user_profiles rec ON rec."userId" = ru.id AND rec."deletedAt" IS NULL'
        ' WHERE a."patientId" = :p AND a."tenantId" = :t AND a."deletedAt" IS NULL'
        ' ORDER BY a."appointmentDate" DESC, a."startTime" DESC, a."createdAt" DESC',
        **who)


def prescription_items(conn: Connection, **who) -> list:
    return _rows(
        conn,
        'SELECT i."prescriptionId", i.medication, i.dosage FROM appointment_prescription_items i'
        ' JOIN appointment_prescriptions rx ON rx.id = i."prescriptionId"'
        ' JOIN appointments a ON a.id = rx."appointmentId"'
        ' WHERE a."patientId" = :p AND a."tenantId" = :t AND i."deletedAt" IS NULL',
        **who)


def invoices(conn: Connection, **who) -> list:
    return _rows(
        conn,
        'SELECT id, "invoiceNumber", "invoiceDate", total, status, notes FROM patient_invoices'
        ' WHERE "patientId" = :p AND "tenantId" = :t AND "deletedAt" IS NULL'
        ' ORDER BY "invoiceDate" DESC, "createdAt" DESC LIMIT 10',
        **who)


def invoice_lines(conn: Connection, **who) -> list:
    return _rows(
        conn,
        'SELECT i."invoiceId", i.description FROM patient_invoice_items i'
        ' JOIN patient_invoices v ON v.id = i."invoiceId"'
        ' WHERE v."patientId" = :p AND v."tenantId" = :t AND i."deletedAt" IS NULL',
        **who)


def lab_orders(conn: Connection, **who) -> list:
    return _rows(
        conn,
        'SELECT id, "orderDate"::text AS date, status, "collectedBy" FROM lab_orders'
        ' WHERE "patientId" = :p AND "tenantId" = :t ORDER BY "orderDate" DESC, "createdAt" DESC'
        " LIMIT 10",
        **who)


def lab_tests(conn: Connection, **who) -> list:
    return _rows(
        conn,
        'SELECT i.id, i."orderId", i."testName" FROM lab_order_items i'
        ' JOIN lab_orders o ON o.id = i."orderId" WHERE o."patientId" = :p AND o."tenantId" = :t',
        **who)


def lab_results(conn: Connection, **who) -> list:
    return _rows(
        conn,
        'SELECT r."orderItemId", r."paramName", r.value FROM lab_result_entries r'
        ' JOIN lab_order_items i ON i.id = r."orderItemId" JOIN lab_orders o ON o.id = i."orderId"'
        ' WHERE o."patientId" = :p AND o."tenantId" = :t',
        **who)

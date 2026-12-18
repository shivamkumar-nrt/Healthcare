"""All SQL for patient portal booking. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection


def find_mine(conn: Connection, patient_id: str, appointment_id: str):
    return conn.execute(text(
        'SELECT id::text AS id, "tenantId"::text AS tenant, "doctorId"::text AS doctor,'
        ' "departmentId"::text AS department, "branchId"::text AS branch,'
        ' "appointmentDate"::text AS day, "startTime" AS start, "visitType"::text AS "visitType",'
        ' status::text AS status, notes FROM appointments WHERE id = :id AND "patientId" = :p'
        ' AND "deletedAt" IS NULL'), {"id": appointment_id, "p": patient_id}).mappings().first()


def insert_activity_log(conn: Connection, params: dict) -> None:
    conn.execute(text(
        'INSERT INTO activity_logs ("tenantId", "actorUserId", "actorNamespace", action,'
        ' "entityType", "entityId", "oldData", "newData") VALUES (:tenant, :actor,'
        " 'tenant', :action, 'appointment', :id, CAST(:old AS jsonb),"
        " CAST(:new AS jsonb))"), params)


def find_consultation_type(conn: Connection, tenant: str, doctor: str, type_id: str):
    return conn.execute(text(
        'SELECT name, amount, "taxRateId"::text AS "taxRateId", "gstPercent", "taxTreatment"::text'
        ' AS "taxTreatment" FROM staff_consultation_types WHERE id = :id AND "tenantId" = :t'
        ' AND "userId" = :u AND "deletedAt" IS NULL'),
        {"id": type_id, "t": tenant, "u": doctor}).mappings().first()


def recent_duplicate(conn: Connection, params: dict):
    return conn.execute(text(
        'SELECT id::text FROM appointments WHERE "patientId" = :p AND "tenantId" = :tenantId'
        ' AND "doctorId" = :doctorId AND "departmentId" = :departmentId AND "branchId" = :branchId'
        ' AND "appointmentDate" = :appointmentDate AND "startTime" = :startTime AND status::text IN'
        " ('scheduled', 'confirmed', 'checked_in', 'in_consultation') AND \"deletedAt\" IS NULL"
        " AND \"createdAt\" >= :since ORDER BY \"createdAt\" DESC LIMIT 1"),
        params).scalar()


def insert_appointment(conn: Connection, values: dict):
    names = ", ".join(f'"{k}"' for k in values)
    return conn.execute(text(
        f"INSERT INTO appointments ({names}) VALUES ({', '.join(f':{k}' for k in values)})"
        " RETURNING id"), values).scalar_one()


def hold_invoice(conn: Connection, minutes: int, invoice_id: str, tenant: str) -> None:
    conn.execute(text(
        'UPDATE patient_invoices SET "paymentDeadlineAt" = now() +'
        ' make_interval(mins => :m), "updatedAt" = now() WHERE id = :id AND "tenantId" = :t'
        " AND status::text IN ('pending', 'partial')"),
        {"m": minutes, "id": invoice_id, "t": tenant})


def pending_refunds(conn: Connection, appointment_id: str):
    return conn.execute(text(
        'SELECT i.id::text AS id, (SELECT count(*) FROM patient_refunds r WHERE r."invoiceId"'
        " = i.id AND r.status::text = 'pending' AND r.\"deletedAt\" IS NULL) AS n FROM"
        ' patient_invoices i WHERE i."appointmentId" = :id AND i."deletedAt" IS NULL LIMIT 1'),
        {"id": appointment_id}).first()

"""All SQL for patient portal appointments and invoices. Receives an open connection."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.patient_portal_visits.entity.patient_portal_visits_entity import DOCTOR as _DOCTOR
from app.modules.patient_portal_visits.entity.patient_portal_visits_entity import MINE as _MINE


def invoiced_rows(conn: Connection, params: dict):
    return conn.execute(
        text('SELECT "appointmentId"::text, id::text FROM patient_invoices WHERE '
             + _MINE.format("") + ' AND "deletedAt" IS NULL ORDER BY "invoiceDate" DESC'),
        params)


def appointment_rows(conn: Connection, where: str, params: dict) -> list:
    return conn.execute(
        text('SELECT a.id::text AS id, a."appointmentDate"::text AS day, a."startTime",'
             ' a."visitType"::text AS "visitType", a.status::text AS status, a.reason, a.notes,'
             ' t.name AS clinic, d.name AS department, u.email, up."firstName", up."lastName",'
             ' up.specialization, up."consultationFee", pr.id::text AS prescription,'
             ' m.id AS meeting, m.provider::text AS provider, m.status::text AS "meetingStatus",'
             ' m."joinUrl" FROM appointments a'
             ' LEFT JOIN tenants t ON t.id = a."tenantId" AND t."deletedAt" IS NULL'
             ' LEFT JOIN departments d ON d.id = a."departmentId" AND d."deletedAt" IS NULL'
             + _DOCTOR +
             ' LEFT JOIN appointment_prescriptions pr ON pr."appointmentId" = a.id'
             ' AND pr."deletedAt" IS NULL'
             ' LEFT JOIN appointment_meetings m ON m."appointmentId" = a.id'
             ' AND m."deletedAt" IS NULL'
             f' WHERE {where} AND a."deletedAt" IS NULL'
             ' ORDER BY a."appointmentDate" DESC, a."startTime" DESC'), params).mappings().all()


def child_rows(conn: Connection, table: str, columns: str, ids: list, order: str):
    return conn.execute(
        text(f'SELECT "invoiceId"::text AS invoice, {columns} FROM {table}'
             ' WHERE "invoiceId" = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL'
             f" ORDER BY {order}"), {"ids": ids}).mappings()


def invoice_rows(conn: Connection, patient_id: str, tenant_ids: list) -> list:
    return conn.execute(
        text('SELECT i.id::text AS id, i."invoiceNumber", i."invoiceDate", i."dueDate"::text AS'
             ' due, i.status::text AS status, i.discount, i.total, i."amountPaid",'
             ' i."amountDue", i.currency, i."paymentMethod"::text AS method, i."paidAt",'
             ' i."refundStatus"::text AS refund, a.id::text AS appointment, t.name AS clinic,'
             ' u.email, up."firstName", up."lastName" FROM patient_invoices i'
             ' LEFT JOIN tenants t ON t.id = i."tenantId" AND t."deletedAt" IS NULL'
             ' LEFT JOIN appointments a ON a.id = i."appointmentId" AND a."deletedAt" IS NULL'
             + _DOCTOR +
             ' WHERE i."patientId" = :p AND i."tenantId" = ANY(CAST(:tenants AS uuid[]))'
             ' AND i."deletedAt" IS NULL ORDER BY i."invoiceDate" DESC'),
        {"p": patient_id, "tenants": tenant_ids}).mappings().all()


def invoice_links(conn: Connection, patient_id: str, tenant_ids: list) -> list:
    return conn.execute(
        text('SELECT id::text, "appointmentId"::text FROM patient_invoices WHERE '
             + _MINE.format("")), {"p": patient_id, "tenants": tenant_ids}).all()


def patient_exists(conn: Connection, patient_id: str):
    return conn.execute(text('SELECT 1 FROM patients WHERE id = :p AND "deletedAt" IS NULL'),
                        {"p": patient_id}).first()


def invoice_tenant(conn: Connection, invoice_id: str, patient_id: str):
    return conn.execute(
        text('SELECT "tenantId"::text FROM patient_invoices WHERE id = :id AND "patientId" = :p'
             ' AND "deletedAt" IS NULL'), {"id": invoice_id, "p": patient_id}).scalar()

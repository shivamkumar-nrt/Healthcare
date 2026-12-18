"""All SQL for the notices a bill sends: the invoice context and the patient's notifications."""

from sqlalchemy import text

from app.modules.billing.entity.billing_entity import LIVE


def invoice_context(conn, invoice_id: str):
    return conn.execute(text(
        'SELECT i.*, p.id AS "pid", p.email AS "patientEmail", p.phone AS "patientPhone", p."fullName" AS "patientName",'
        ' t.name AS "clinicName" FROM patient_invoices i JOIN patients p ON p.id ='
        ' i."patientId" AND p."deletedAt" IS NULL LEFT JOIN tenants t ON t.id = i."tenantId"'
        ' AND t."deletedAt" IS NULL WHERE i.id = :id AND i."deletedAt" IS NULL'),
        {"id": invoice_id}).mappings().first()


def find_notification(conn, values: dict):
    return conn.execute(text(
        'SELECT id FROM patient_notifications WHERE "patientId" = :patient AND "tenantId" ='
        f' :tenant AND "entityType" = :type AND "entityId" = :entity AND {LIVE} LIMIT 1'),
        values).scalar()


def hide_notification(conn, notification_id) -> None:
    conn.execute(text('UPDATE patient_notifications SET "deletedAt" = now()'
                      " WHERE id = :id"), {"id": notification_id})


def update_notification(conn, values: dict) -> None:
    conn.execute(text(
        "UPDATE patient_notifications SET title = :title, message = :message,"
        ' type = :kind, "actionLabel" = \'View invoice\', "actionUrl" = :url,'
        ' "updatedAt" = now() WHERE id = :id AND (title, message, "actionUrl") IS DISTINCT'
        " FROM (:title, :message, :url)"), values)


def insert_notification(conn, values: dict) -> None:
    conn.execute(text(
        'INSERT INTO patient_notifications ("patientId", "tenantId", title, message, type,'
        ' "entityType", "entityId", "actionLabel", "actionUrl") VALUES (:patient, :tenant,'
        " :title, :message, :kind, :type, :entity, 'View invoice', :url)"), values)


def latest_success_payment(conn, invoice_id: str):
    return conn.execute(text(
        'SELECT amount, method, "paidAt" FROM patient_payments WHERE "invoiceId" = :id'
        f" AND status = 'success' AND {LIVE} ORDER BY \"paidAt\" DESC LIMIT 1"),
        {"id": invoice_id}).mappings().first()


def latest_refund_amount(conn, invoice_id: str):
    return conn.execute(text(
        'SELECT amount FROM patient_refunds WHERE "invoiceId" = :id AND'
        f' {LIVE} ORDER BY "createdAt" DESC LIMIT 1'), {"id": invoice_id}).scalar()


def invoice_patient(conn, tenant_id: str, invoice_id: str):
    return conn.execute(text(
        'SELECT i."patientId", p.email FROM patient_invoices i LEFT JOIN patients p ON'
        ' p.id = i."patientId" AND p."deletedAt" IS NULL WHERE i.id = :id AND'
        ' i."tenantId" = :tenant AND i."deletedAt" IS NULL'),
        {"id": invoice_id, "tenant": tenant_id}).mappings().first()


def patient_full_name(conn, tenant_id: str, patient_id: str):
    return conn.execute(text(
        'SELECT p."fullName" FROM patient_tenant_links l JOIN patients p ON p.id ='
        ' l."patientId" AND p."deletedAt" IS NULL WHERE l."tenantId" = :tenant AND'
        ' l."patientId" = :patient AND l."deletedAt" IS NULL LIMIT 1'),
        {"tenant": tenant_id, "patient": patient_id}).scalar()

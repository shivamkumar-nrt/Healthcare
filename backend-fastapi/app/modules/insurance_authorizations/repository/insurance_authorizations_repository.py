"""All SQL for insurance authorisations. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection


def patient_invoices(conn: Connection, tenant_id: str, patient_id) -> list:
    return conn.execute(
        text('SELECT id, "invoiceNumber", total, status FROM patient_invoices'
             ' WHERE "tenantId" = :tenant AND "patientId" = :patient AND "deletedAt" IS NULL'
             ' ORDER BY "invoiceDate" DESC LIMIT 50'),
        {"tenant": tenant_id, "patient": patient_id}).mappings().all()


def invoice_exists(conn: Connection, tenant_id: str, patient_id, number: str) -> bool:
    return bool(conn.execute(
        text('SELECT 1 FROM patient_invoices WHERE "tenantId" = :tenant'
             ' AND "patientId" = :patient AND "invoiceNumber" = :number'
             ' AND "deletedAt" IS NULL'),
        {"tenant": tenant_id, "patient": patient_id, "number": number}).first())

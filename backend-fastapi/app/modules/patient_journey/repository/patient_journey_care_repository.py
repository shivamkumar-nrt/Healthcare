"""All SQL for the billing ledger, consent and the communication register."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.patient_journey.entity.patient_journey_entity import SCOPE
from app.modules.patient_journey.repository.patient_journey_common_repository import rows


def invoices(conn: Connection, **params) -> list[dict]:
    return rows(conn, f'SELECT * FROM patient_invoices WHERE {SCOPE}'
                      ' ORDER BY "invoiceDate" DESC', **params)


def invoice_items(conn: Connection, ids: list) -> list[dict]:
    return rows(conn, 'SELECT * FROM patient_invoice_items WHERE "invoiceId" ='
                      ' ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL', ids=ids)


def payments(conn: Connection, tenant_id: str, ids: list) -> list[dict]:
    return rows(
        conn, 'SELECT * FROM patient_payments WHERE "tenantId" = :tenant AND "invoiceId" ='
        ' ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL ORDER BY "paidAt" DESC',
        tenant=tenant_id, ids=ids)


def pos_sales(conn: Connection, **params) -> list[dict]:
    return rows(conn, f'SELECT * FROM pharmacy_pos_sales WHERE {SCOPE}'
                      ' ORDER BY "createdAt" DESC', **params)


def update_consent(conn: Connection, values: dict) -> None:
    conn.execute(
        text('UPDATE patients SET "whatsappConsent" = :whatsappConsent,'
             ' "promotionalConsent" = :promotionalConsent, "preferredChannel" = :preferredChannel,'
             ' "preferredLanguage" = :preferredLanguage, "consentCapturedAt" = :now,'
             ' "updatedAt" = now() WHERE id = :id'),
        values)


def communication_ids(conn: Connection, **params) -> list[dict]:
    return rows(conn, f"SELECT id FROM patient_communications WHERE id = :id AND {SCOPE}",
                **params)


def last_step(conn: Connection, communication_id: str):
    return conn.execute(
        text('SELECT COALESCE(max(step), 0) FROM patient_communication_escalations'
             ' WHERE "communicationId" = :id AND "deletedAt" IS NULL'),
        {"id": communication_id}).scalar()

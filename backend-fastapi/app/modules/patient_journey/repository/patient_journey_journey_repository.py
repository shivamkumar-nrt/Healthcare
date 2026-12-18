"""All SQL for the journey page payload."""

from sqlalchemy.engine import Connection

from app.modules.patient_journey.entity.patient_journey_entity import SCOPE
from app.modules.patient_journey.repository.patient_journey_common_repository import rows


def of_table(conn: Connection, table: str, order: str, **params) -> list[dict]:
    return rows(conn, f"SELECT * FROM {table} WHERE {SCOPE} ORDER BY {order}", **params)


def appointments(conn: Connection, **params) -> list[dict]:
    return rows(
        conn,
        'SELECT a.*, pr."firstName" AS "doctorFirst", pr."lastName" AS "doctorLast",'
        ' d.name AS "departmentName" FROM appointments a'
        ' LEFT JOIN users u ON u.id = a."doctorId" AND u."deletedAt" IS NULL'
        ' LEFT JOIN user_profiles pr ON pr."userId" = u.id AND pr."deletedAt" IS NULL'
        ' LEFT JOIN departments d ON d.id = a."departmentId" AND d."deletedAt" IS NULL'
        ' WHERE a."patientId" = :patient AND a."tenantId" = :tenant AND a."deletedAt" IS NULL'
        ' ORDER BY a."appointmentDate" DESC, a."startTime" DESC', **params)


def labs(conn: Connection, **params) -> list[dict]:
    return rows(conn, 'SELECT * FROM lab_orders WHERE "patientId" = :patient'
                      ' AND "tenantId" = :tenant ORDER BY "orderDate" DESC', **params)


def prescription_items(conn: Connection, ids: list) -> list[dict]:
    return rows(
        conn, 'SELECT * FROM appointment_prescription_items WHERE "prescriptionId" = ANY(CAST(:ids AS'
        ' uuid[])) AND "deletedAt" IS NULL', ids=ids)


def lab_items(conn: Connection, ids: list) -> list[dict]:
    return rows(conn, 'SELECT * FROM lab_order_items WHERE "orderId" = ANY(:ids)', ids=ids)


def lab_results(conn: Connection, ids: list) -> list[dict]:
    return rows(
        conn, 'SELECT * FROM lab_result_entries WHERE "orderItemId" = ANY(CAST(:ids AS uuid[]))',
        ids=ids)


def escalations(conn: Connection, ids: list) -> list[dict]:
    return rows(
        conn, 'SELECT * FROM patient_communication_escalations WHERE "communicationId" ='
        ' ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL', ids=ids)


def invoice_items(conn: Connection, ids: list) -> list[dict]:
    return rows(
        conn, 'SELECT * FROM patient_invoice_items WHERE "invoiceId" = ANY(CAST(:ids AS uuid[]))'
        ' AND "deletedAt" IS NULL', ids=ids)


def payments(conn: Connection, tenant_id: str, ids: list) -> list[dict]:
    return rows(
        conn, 'SELECT * FROM patient_payments WHERE "tenantId" = :tenant AND "invoiceId" ='
        ' ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL ORDER BY "paidAt" DESC',
        tenant=tenant_id, ids=ids)


def siblings(conn: Connection, tenant_id: str, phone: str, patient_id) -> list[dict]:
    return rows(
        conn, 'SELECT p.* FROM patients p JOIN patient_tenant_links l ON l."patientId" = p.id'
        ' AND l."tenantId" = :tenant AND l."deletedAt" IS NULL WHERE p."normalizedPhone" = :phone'
        ' AND p."deletedAt" IS NULL AND p.id <> :patient',
        tenant=tenant_id, phone=phone, patient=patient_id)


def cached_summary(conn: Connection, **params) -> list[dict]:
    return rows(conn, f"SELECT * FROM patient_journey_summaries WHERE {SCOPE} LIMIT 1", **params)


def last_chat(conn: Connection, **params) -> list[dict]:
    return rows(
        conn, f"SELECT \"lastMessageAt\" FROM live_chat_conversations WHERE {SCOPE}"
        " AND type IN ('patient_clinic', 'patient_staff') AND \"lastMessageAt\" IS NOT NULL"
        ' ORDER BY "lastMessageAt" DESC LIMIT 1', **params)

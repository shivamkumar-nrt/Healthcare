"""All SQL for the patient's own documents and outside lab reports."""

from sqlalchemy import text
from sqlalchemy.engine import Connection


def patient_exists(conn: Connection, patient_id: str):
    return conn.execute(text('SELECT 1 FROM patients WHERE id = :p AND "deletedAt" IS NULL'),
                        {"p": patient_id}).first()


def linked_tenant_ids(conn: Connection, patient_id: str) -> list[str]:
    return [str(t) for t in conn.execute(
        text('SELECT "tenantId" FROM patient_tenant_links WHERE "patientId" = :p'
             ' AND "deletedAt" IS NULL'), {"p": patient_id}).scalars()]


def set_lab_report_details(conn: Connection, document_id, lab_name, report_date) -> None:
    conn.execute(
        text('UPDATE patient_documents SET "externalLabName" = :lab, "reportDate" ='
             ' CAST(:day AS date), "updatedAt" = now() WHERE id = :id'),
        {"lab": lab_name, "day": report_date, "id": document_id})


def open_lab_orders(conn: Connection, patient_id: str, tenant_id: str, open_statuses: list):
    return conn.execute(
        text('SELECT o.id, o."doctorId"::text AS doctor, o."branchId"::text AS branch'
             ' FROM lab_orders o WHERE o."patientId" = :p AND o."tenantId" = :t'
             " AND o.status::text = ANY(:open) ORDER BY o.\"orderDate\" DESC"),
        {"p": patient_id, "t": tenant_id, "open": open_statuses}).mappings().all()


def unverified_items(conn: Connection, order_ids: list):
    return conn.execute(
        text('SELECT i."testId"::text AS test, i."testName" AS name FROM lab_order_items i'
             ' JOIN lab_orders o ON o.id = i."orderId" WHERE i."orderId" = ANY(:ids)'
             ' AND i."verifiedAt" IS NULL ORDER BY o."orderDate" DESC, i.id'),
        {"ids": order_ids}).mappings()


def test_parameter_names(conn: Connection, test_id: str):
    return conn.execute(text('SELECT name FROM lab_test_parameters WHERE "testId" = :t'),
                        {"t": test_id}).scalars()


def set_ai_extraction(conn: Connection, document_id, tenant_id, extraction_json: str) -> None:
    conn.execute(text('UPDATE patient_documents SET "aiExtraction" = CAST(:x AS jsonb),'
                      ' "updatedAt" = now() WHERE id = :i AND "tenantId" = :t'),
                 {"x": extraction_json, "i": document_id, "t": tenant_id})


def own_portal_document(conn: Connection, document_id: str, patient_id: str, tenants: list):
    return conn.execute(
        text('SELECT d.id, d."tenantId"::text AS tenant, d."fileId", f.size,'
             ' f."storagePath" FROM patient_documents d LEFT JOIN file_manager_files f'
             ' ON f.id = d."fileId" AND f."deletedAt" IS NULL WHERE d.id = :id'
             ' AND d."patientId" = :p AND d."tenantId" = ANY(CAST(:tenants AS uuid[]))'
             " AND d.source::text = 'PATIENT_PORTAL'"
             " AND d.\"documentType\"::text = 'UPLOADED_DOCUMENT' AND d.\"deletedAt\" IS NULL"),
        {"id": document_id, "p": patient_id, "tenants": tenants}).mappings().first()


def delete_document_row(conn: Connection, document_id) -> None:
    conn.execute(text("DELETE FROM patient_documents WHERE id = :id"), {"id": document_id})


def delete_file_row(conn: Connection, file_id) -> None:
    conn.execute(text("DELETE FROM file_manager_files WHERE id = :id"), {"id": file_id})

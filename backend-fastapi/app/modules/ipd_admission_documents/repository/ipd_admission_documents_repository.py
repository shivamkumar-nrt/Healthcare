"""All SQL for admission documents. Receives an open connection; owns no transactions."""

from app.modules.ipd_admission_documents.entity.ipd_admission_documents_entity import TABLE
from app.modules.ipd_beds.repository import ipd_beds_repository as beds
from app.modules.ipd_beds.service.ipd_beds_common_service import now


def profile_names(conn, ids: list) -> list[dict]:
    return beds.rows(
        conn, 'SELECT "userId", "firstName", "lastName" FROM user_profiles'
        ' WHERE "userId" = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL', ids=ids)


def user_emails(conn, ids: list) -> list[dict]:
    return beds.rows(
        conn, 'SELECT id, email FROM users'
        ' WHERE id = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL', ids=ids)


def find_document(conn, tenant_id: str, admission_id: str, document_id: str) -> dict | None:
    return beds.one(
        conn, f'SELECT * FROM {TABLE} WHERE id = :id AND "admissionId" = :admission'
        ' AND "tenantId" = :tenant AND "deletedAt" IS NULL',
        id=document_id, admission=admission_id, tenant=tenant_id)


def list_documents(conn, tenant_id: str, admission_id: str) -> list[dict]:
    return beds.rows(
        conn, f'SELECT * FROM {TABLE} WHERE "tenantId" = :tenant'
        ' AND "admissionId" = :admission AND "deletedAt" IS NULL ORDER BY "uploadedAt" DESC',
        tenant=tenant_id, admission=admission_id)


def count_documents(conn, tenant_id: str, admission_id: str) -> int:
    return beds.one(
        conn, f'SELECT count(*) AS n FROM {TABLE} WHERE "tenantId" = :tenant'
        ' AND "admissionId" = :admission AND "deletedAt" IS NULL',
        tenant=tenant_id, admission=admission_id)["n"]


def insert_document(conn, values: dict) -> dict:
    return beds.insert(conn, TABLE, values)


def soft_delete(conn, document: dict) -> None:
    beds.update(conn, TABLE, document, {"deletedAt": now()})

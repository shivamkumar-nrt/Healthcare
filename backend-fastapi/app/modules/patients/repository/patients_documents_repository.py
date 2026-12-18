"""SQL for patient documents, their folders, files and the storage meter."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.patients.entity.patients_entity import DOCUMENT_SELECT


def document_rows(conn: Connection, tenant_id: str, patient_id: str, kind: str | None) -> list:
    where = ' AND d."documentType"::text = :kind' if kind else ""
    return conn.execute(
        text(f'{DOCUMENT_SELECT}{where} ORDER BY d."createdAt" DESC'),
        {"t": tenant_id, "p": patient_id, "kind": kind}).mappings().all()


def find_folder(conn: Connection, tenant_id: str, name: str, parent_id):
    return conn.execute(
        text('SELECT id FROM file_manager_folders WHERE "tenantId" = :t'
             ' AND LOWER(name) = LOWER(:n) AND "deletedAt" IS NULL AND '
             + ('"parentId" = :parent' if parent_id else '"parentId" IS NULL') + " LIMIT 1"),
        {"t": tenant_id, "n": name, "parent": parent_id}).scalar()


def template_files(conn: Connection, tenant_id: str, folder_id):
    return conn.execute(
        text('SELECT id, name, title, "mimeType", "storagePath" FROM file_manager_files'
             ' WHERE "tenantId" = :t AND "folderId" = :f AND "deletedAt" IS NULL'
             " ORDER BY name ASC"), {"t": tenant_id, "f": folder_id}).mappings()


def appointment_belongs(conn: Connection, appointment_id: str, patient_id, tenant_id: str):
    return conn.execute(
        text('SELECT 1 FROM appointments WHERE id = :id AND "patientId" = :p'
             ' AND "tenantId" = :t AND "deletedAt" IS NULL'),
        {"id": appointment_id, "p": patient_id, "t": tenant_id}).first()


def find_canvas(conn: Connection, tenant_id: str, patient_id: str, document_id: str):
    return conn.execute(
        text(f'{DOCUMENT_SELECT} AND d.id = :id AND d."documentType"::text = \'EDUCATION_CANVAS\''),
        {"t": tenant_id, "p": patient_id, "id": document_id}).mappings().first()


def insert(conn: Connection, table: str, values: dict) -> str:
    names = ", ".join(f'"{key}"' for key in values)
    binds = ", ".join(f":{key}" for key in values)
    return str(conn.execute(
        text(f"INSERT INTO {table} ({names}) VALUES ({binds}) RETURNING id"), values).scalar_one())


def find_folder_exact(conn: Connection, tenant_id: str, name: str, parent_id):
    return conn.execute(
        text('SELECT id FROM file_manager_folders WHERE "tenantId" = :t AND name = :n'
             ' AND "deletedAt" IS NULL AND '
             + ('"parentId" = :parent' if parent_id else '"parentId" IS NULL') + " LIMIT 1"),
        {"t": tenant_id, "n": name, "parent": parent_id}).scalar()


def latest_usage_snapshot(conn: Connection, tenant_id: str):
    return conn.execute(
        text('SELECT id, "storageUsedGb" FROM tenant_subscription_usage_snapshots'
             ' WHERE "tenantId" = :t AND "deletedAt" IS NULL ORDER BY "capturedAt" DESC LIMIT 1'),
        {"t": tenant_id}).mappings().first()


def update_usage_snapshot(conn: Connection, params: dict) -> None:
    conn.execute(
        text('UPDATE tenant_subscription_usage_snapshots SET "storageUsedGb" = :u,'
             ' "capturedAt" = :at, "updatedAt" = now() WHERE id = :id'), params)


def update_document(conn: Connection, values: dict) -> None:
    conn.execute(
        text('UPDATE patient_documents SET "fileId" = :fileId, title = :title,'
             ' "appointmentId" = :appointmentId,'
             ' "canvasData" = CAST(:canvasData AS jsonb), "updatedAt" = now()'
             " WHERE id = :id"), values)


def document_row(conn: Connection, tenant_id: str, patient_id, document_id: str):
    return conn.execute(
        text(f"{DOCUMENT_SELECT} AND d.id = :id"),
        {"t": tenant_id, "p": patient_id, "id": document_id}).mappings().one()

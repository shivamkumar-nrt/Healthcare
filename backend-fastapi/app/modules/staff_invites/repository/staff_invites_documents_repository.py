"""All SQL for staff documents. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.staff_invites.entity.staff_invites_entity import DOCUMENT_SELECT


def staff_exists(conn: Connection, tenant_id: str, user_id: str) -> bool:
    return bool(conn.execute(
        text('SELECT 1 FROM users WHERE id = :id AND "tenantId" = :tenant'
             ' AND "deletedAt" IS NULL'), {"id": user_id, "tenant": tenant_id}).first())


def list_for_user(conn: Connection, tenant_id: str, user_id: str) -> list:
    return conn.execute(text(DOCUMENT_SELECT + ' ORDER BY d."createdAt"'),
                        {"tenant": tenant_id, "user": user_id}).mappings().all()


def list_of_kind(conn: Connection, tenant_id: str, user_id: str, kind: str) -> list:
    return conn.execute(text(DOCUMENT_SELECT + " AND d.kind = :kind"),
                        {"tenant": tenant_id, "user": user_id,
                         "kind": kind}).mappings().all()


def find_owned(conn: Connection, tenant_id: str, user_id: str, document_id: str):
    return conn.execute(text(DOCUMENT_SELECT + " AND d.id = :id"),
                        {"tenant": tenant_id, "user": user_id,
                         "id": document_id}).mappings().first()


def latest_usage_snapshot(conn: Connection, tenant_id: str):
    return conn.execute(
        text('SELECT id, "storageUsedGb" FROM tenant_subscription_usage_snapshots'
             ' WHERE "tenantId" = :tenant AND "deletedAt" IS NULL'
             ' ORDER BY "capturedAt" DESC LIMIT 1'), {"tenant": tenant_id}).first()


def set_storage_used(conn: Connection, snapshot_id, used: str) -> None:
    conn.execute(
        text('UPDATE tenant_subscription_usage_snapshots SET "storageUsedGb" = :used,'
             ' "capturedAt" = now(), "updatedAt" = now() WHERE id = :id'),
        {"used": used, "id": snapshot_id})


def delete_rows(conn: Connection, document_id, file_id) -> None:
    conn.execute(text("DELETE FROM staff_documents WHERE id = :id"), {"id": document_id})
    conn.execute(text("DELETE FROM file_manager_files WHERE id = :id"), {"id": file_id})


def insert_file(conn: Connection, tenant_id: str, name: str, path: str, mime_type: str,
                size: int, kind: str):
    return conn.execute(
        text('INSERT INTO file_manager_files ("tenantId", name, "storagePath",'
             ' "mimeType", size, title) VALUES (:tenant, :name, :path, :mime, :size,'
             " :kind) RETURNING id"),
        {"tenant": tenant_id, "name": name, "path": path, "mime": mime_type,
         "size": size, "kind": kind}).scalar_one()


def insert_document(conn: Connection, tenant_id: str, user_id: str, kind: str, file_id):
    return conn.execute(
        text('INSERT INTO staff_documents ("tenantId", "userId", kind, "fileId",'
             ' "isVerified") VALUES (:tenant, :user, :kind, :file, false)'
             ' RETURNING id, "createdAt"'),
        {"tenant": tenant_id, "user": user_id, "kind": kind,
         "file": file_id}).first()

"""All SQL for staff documents and the files and storage figures behind them."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

ROWS = (
    'SELECT d.id, d.kind, d."fileId", d."isVerified", d."createdAt", f.name, f."mimeType", f.size,'
    ' f."storagePath" FROM staff_documents d LEFT JOIN file_manager_files f ON f.id = d."fileId"'
    ' AND f."deletedAt" IS NULL WHERE d."tenantId" = :t AND d."userId" = :u'
    ' AND d."deletedAt" IS NULL'
)


def staff_exists(conn: Connection, tenant_id: str, user_id: str) -> bool:
    return bool(conn.execute(
        text('SELECT 1 FROM users WHERE id = :id AND "tenantId" = :t AND "deletedAt" IS NULL'),
        {"id": user_id, "t": tenant_id},
    ).first())


def latest_snapshot(conn: Connection, tenant_id: str):
    return conn.execute(
        text('SELECT id, "storageUsedGb" FROM tenant_subscription_usage_snapshots'
             ' WHERE "tenantId" = :t AND "deletedAt" IS NULL ORDER BY "capturedAt" DESC LIMIT 1'),
        {"t": tenant_id},
    ).first()


def update_snapshot(conn: Connection, snapshot_id, used: str, captured_at) -> None:
    conn.execute(
        text('UPDATE tenant_subscription_usage_snapshots SET "storageUsedGb" = :used,'
             ' "capturedAt" = :now, "updatedAt" = now() WHERE id = :id'),
        {"used": used, "now": captured_at, "id": snapshot_id},
    )


def delete_rows(conn: Connection, document_id, file_id) -> None:
    conn.execute(text("DELETE FROM staff_documents WHERE id = :id"), {"id": document_id})
    conn.execute(text("DELETE FROM file_manager_files WHERE id = :id"), {"id": file_id})


def list_documents(conn: Connection, tenant_id: str, user_id: str):
    return conn.execute(text(ROWS + ' ORDER BY d."createdAt" ASC'),
                        {"t": tenant_id, "u": user_id}).mappings()


def list_of_kind(conn: Connection, params: dict) -> list:
    return conn.execute(text(ROWS + " AND d.kind = :kind"), params).mappings().all()


def insert_file(conn: Connection, params: dict):
    return conn.execute(
        text('INSERT INTO file_manager_files ("tenantId", name, "storagePath", "mimeType",'
             " size, title) VALUES (:t, :name, :path, :mime, :size, :kind) RETURNING id"),
        params,
    ).scalar_one()


def insert_document(conn: Connection, params: dict):
    return conn.execute(
        text('INSERT INTO staff_documents ("tenantId", "userId", kind, "fileId",'
             ' "isVerified") VALUES (:t, :u, :kind, :file, false) RETURNING id'),
        params,
    ).scalar_one()


def find_saved(conn: Connection, params: dict):
    """The document row just written (raises if it is missing)."""
    return conn.execute(text(ROWS + " AND d.id = :id"), params).mappings().one()


def find_owned(conn: Connection, tenant_id: str, user_id: str, document_id: str):
    return conn.execute(text(ROWS + " AND d.id = :id"),
                        {"t": tenant_id, "u": user_id, "id": document_id}).mappings().first()

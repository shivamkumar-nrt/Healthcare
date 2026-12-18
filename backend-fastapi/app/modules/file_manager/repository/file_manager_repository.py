"""All SQL for the file manager. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.file_manager.entity.file_manager_entity import FILE_COLUMNS, FOLDER_COLUMNS, LIVE

_TREE = (
    "WITH RECURSIVE tree AS (SELECT id FROM file_manager_folders WHERE id = :id"
    f" AND {LIVE} UNION ALL SELECT c.id FROM file_manager_folders c"
    ' JOIN tree p ON c."parentId" = p.id WHERE c."tenantId" = :tenant'
    ' AND c."deletedAt" IS NULL) '
)
_TREE_FILES = (
    _TREE + 'SELECT f.id, f."storagePath", f.size FROM file_manager_files f'
    ' JOIN tree ON f."folderId" = tree.id WHERE f."tenantId" = :tenant AND f."deletedAt" IS NULL'
)


def find_folder(conn: Connection, tenant_id, folder_id):
    return conn.execute(text(
        f"SELECT {FOLDER_COLUMNS} FROM file_manager_folders WHERE id = :id AND {LIVE}"),
        {"id": folder_id, "tenant": tenant_id}).mappings().first()


def find_file(conn: Connection, tenant_id, file_id: str):
    return conn.execute(text(
        f"SELECT {FILE_COLUMNS} FROM file_manager_files WHERE id = :id AND {LIVE}"),
        {"id": file_id, "tenant": tenant_id}).mappings().first()


def list_folders(conn: Connection, tenant_id, folder_id, include_all: bool) -> list:
    params = {"tenant": tenant_id, "folder": folder_id}
    by_parent = ('"parentId" = :folder' if folder_id else '"parentId" IS NULL')
    result = conn.execute(text(
        f"SELECT {FOLDER_COLUMNS} FROM file_manager_folders WHERE {LIVE}"
        + ("" if include_all else f" AND {by_parent}") + " ORDER BY name"), params)
    return list(result.mappings())


def list_files(conn: Connection, tenant_id, folder_id, include_all: bool) -> list:
    params = {"tenant": tenant_id, "folder": folder_id}
    within = ' AND "folderId" = :folder' if folder_id else (
        "" if include_all else ' AND "folderId" IS NULL')
    # Private files are served by their own permission-checked routes only.
    result = conn.execute(text(
        f"SELECT {FILE_COLUMNS} FROM file_manager_files WHERE {LIVE}"
        f""" AND "storagePath" NOT LIKE '/private/%'{within} ORDER BY "createdAt" DESC"""),
        params)
    return list(result.mappings())


def folder_name_taken(conn: Connection, tenant_id, name: str, parent) -> bool:
    clause = '"parentId" = :parent' if parent else '"parentId" IS NULL'
    return bool(conn.execute(text(
        f"SELECT 1 FROM file_manager_folders WHERE {LIVE}"
        f" AND lower(name) = lower(:name) AND {clause}"),
        {"tenant": tenant_id, "name": name, "parent": parent}).first())


def insert_folder(conn: Connection, values: dict):
    return conn.execute(text(
        'INSERT INTO file_manager_folders ("tenantId", "parentId", name, slug, description)'
        f" VALUES (:tenant, :parent, :name, :slug, :description) RETURNING {FOLDER_COLUMNS}"),
        values).mappings().one()


def latest_usage_snapshot(conn: Connection, tenant_id: str):
    return conn.execute(text(
        'SELECT id, "storageUsedGb" FROM tenant_subscription_usage_snapshots'
        f' WHERE {LIVE} ORDER BY "capturedAt" DESC LIMIT 1'),
        {"tenant": tenant_id}).mappings().first()


def update_usage_snapshot(conn: Connection, params: dict) -> None:
    conn.execute(text(
        'UPDATE tenant_subscription_usage_snapshots SET "storageUsedGb" = :used,'
        ' "capturedAt" = :at WHERE id = :id'), params)


def insert_usage_snapshot(conn: Connection, params: dict) -> None:
    conn.execute(text(
        'INSERT INTO tenant_subscription_usage_snapshots ("tenantId", "storageUsedGb",'
        ' "apiCallsUsed", "apiCallsLimit", "capturedAt")'
        " VALUES (:tenant, :used, 0, 100000, :at)"), params)


def insert_file(conn: Connection, values: dict):
    return conn.execute(text(
        'INSERT INTO file_manager_files ("tenantId", "folderId", name, "storagePath",'
        ' "mimeType", size) VALUES (:tenant, :folder, :name, :path, :mime, :size)'
        f" RETURNING {FILE_COLUMNS}"), values).mappings().one()


def update_file(conn: Connection, file_id: str, changes: dict) -> None:
    sets = ", ".join(f'"{c}" = :{c}' for c in changes)
    conn.execute(text(f"UPDATE file_manager_files SET {sets} WHERE id = :id"),
                 {**changes, "id": file_id})


def delete_file(conn: Connection, file_id: str) -> None:
    conn.execute(text("DELETE FROM file_manager_files WHERE id = :id"), {"id": file_id})


def tree_files(conn: Connection, tenant_id, folder_id: str) -> list:
    return conn.execute(text(_TREE_FILES),
                        {"id": folder_id, "tenant": tenant_id}).mappings().all()


def delete_files(conn: Connection, tenant_id, ids: list) -> None:
    conn.execute(text(
        'DELETE FROM file_manager_files WHERE "tenantId" = :tenant'
        " AND id = ANY(:ids)"), {"tenant": tenant_id, "ids": ids})


def delete_folder(conn: Connection, folder_id: str) -> None:
    conn.execute(text("DELETE FROM file_manager_folders WHERE id = :id"), {"id": folder_id})

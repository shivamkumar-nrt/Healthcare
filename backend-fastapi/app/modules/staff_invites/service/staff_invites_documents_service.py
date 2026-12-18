"""A member's ID proofs and certificates, kept in private storage. Port of
StaffDocumentsService."""

from sqlalchemy.engine import Connection, Engine

from app.core import private_files
from app.common.filters.errors import ApiError, bad_request, not_found
from app.common.interceptors.response import iso_utc
from app.modules.staff_invites.repository import staff_invites_documents_repository as repo
from app.modules.staff_invites.entity.staff_invites_entity import (
    DOCUMENT_TYPES, EXECUTABLE, EXTENSIONS, IMAGE_ONLY, IMAGE_TYPES, KINDS, MAX_PER_KIND, MAX_UPLOAD,
    MB, MIME_TYPES, MULTIPLE,
)

def _assert_safe(file_name: str, mime_type: str) -> None:
    extension = file_name.split(".")[-1].lower()
    mime_type = (mime_type or "").strip().lower()
    if not extension:
        raise bad_request("File extension is required")
    if extension in EXECUTABLE:
        raise bad_request(f"Executable file uploads are not allowed: .{extension}")
    if extension not in EXTENSIONS:
        raise bad_request(f"Unsupported file extension: .{extension}")
    if mime_type and mime_type != "application/octet-stream" and mime_type not in MIME_TYPES:
        raise bad_request(f"Unsupported file type: {mime_type}")


def check_file(kind: str, file_name: str, mime_type: str, data: bytes) -> None:
    if kind not in KINDS:
        raise bad_request("Unknown document type.")
    limit = 5 * MB if kind in IMAGE_ONLY else MAX_UPLOAD
    if len(data) > limit:
        raise ApiError(413, f"The file is too large. The limit is {limit // MB} MB.")
    if not data:
        raise bad_request("The file is empty.")
    _assert_safe(file_name, mime_type)
    if mime_type not in (IMAGE_TYPES if kind in IMAGE_ONLY else DOCUMENT_TYPES):
        raise bad_request("Upload a JPG, PNG or WebP image." if kind in IMAGE_ONLY
                          else "Upload a PDF, JPG, PNG or WebP file.")


def _view(row) -> dict:
    return {"id": str(row["id"]), "kind": row["kind"], "fileName": row["name"] or "",
            "mimeType": row["mimeType"] or "", "size": int(row["size"] or 0),
            "uploadedAt": iso_utc(row["createdAt"]), "isVerified": row["isVerified"]}


def _assert_staff(conn: Connection, tenant_id: str, user_id: str) -> None:
    if not repo.staff_exists(conn, tenant_id, user_id):
        raise not_found("User not found")


def listing(engine: Engine, tenant_id: str, user_id: str) -> list:
    with engine.connect() as conn:
        _assert_staff(conn, tenant_id, user_id)
        rows = repo.list_for_user(conn, tenant_id, user_id)
    return [_view(row) for row in rows]


def _storage_delta(conn: Connection, tenant_id: str, delta: int) -> None:
    if not delta:
        return
    row = repo.latest_usage_snapshot(conn, tenant_id)
    if not row:
        return
    used = max(0.0, float(row.storageUsedGb or 0) + delta / 1024 ** 3)
    repo.set_storage_used(conn, row.id, f"{used:.6f}")


def _remove_rows(conn: Connection, document_id, file_id) -> None:
    repo.delete_rows(conn, document_id, file_id)


def upload(engine: Engine, tenant_id: str, user_id: str, kind: str, file_name: str,
           mime_type: str, data: bytes) -> dict:
    check_file(kind, file_name, mime_type, data)
    with engine.connect() as conn:
        _assert_staff(conn, tenant_id, user_id)
        existing = repo.list_of_kind(conn, tenant_id, user_id, kind)
    if kind in MULTIPLE and len(existing) >= MAX_PER_KIND:
        raise bad_request(f"Up to {MAX_PER_KIND} files can be kept for this document. Remove"
                          " one first.")
    path = private_files.save(tenant_id, f"staff-documents/{user_id}", data, mime_type)
    # Replaced files leave the disk only once the new one is saved.
    replaced = [] if kind in MULTIPLE else existing
    try:
        with engine.begin() as conn:
            file_id = repo.insert_file(conn, tenant_id, file_name[:255], path, mime_type,
                                       len(data), kind)
            for old in replaced:
                _remove_rows(conn, old["id"], old["fileId"])
            row = repo.insert_document(conn, tenant_id, user_id, kind, file_id)
            _storage_delta(conn, tenant_id,
                           len(data) - sum(int(old["size"] or 0) for old in replaced))
    except Exception:
        private_files.delete(tenant_id, path)
        raise
    for old in replaced:
        if old["storagePath"]:
            private_files.delete(tenant_id, old["storagePath"])
    return _view({"id": row.id, "kind": kind, "name": file_name[:255], "mimeType": mime_type,
                  "size": len(data), "createdAt": row.createdAt, "isVerified": False})


def _owned(conn: Connection, tenant_id: str, user_id: str, document_id: str):
    row = repo.find_owned(conn, tenant_id, user_id, document_id)
    if not row:
        raise not_found("Document not found.")
    return row


def open_file(engine: Engine, tenant_id: str, user_id: str, document_id: str) -> tuple:
    """(path on disk, mime type, file name)."""
    with engine.connect() as conn:
        row = _owned(conn, tenant_id, user_id, document_id)
    path = private_files.resolve(tenant_id, row["storagePath"]) if row["storagePath"] else None
    if not path:
        raise not_found("Document file not found.")
    return path, row["mimeType"], row["name"]


def remove(engine: Engine, tenant_id: str, user_id: str, document_id: str) -> dict:
    with engine.begin() as conn:
        row = _owned(conn, tenant_id, user_id, document_id)
        _remove_rows(conn, row["id"], row["fileId"])
        _storage_delta(conn, tenant_id, -int(row["size"] or 0))
    if row["storagePath"]:
        private_files.delete(tenant_id, row["storagePath"])
    return {"id": str(row["id"])}

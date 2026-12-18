"""A staff member's identity documents and certificates. Port of staff-documents.service.ts.

Kept under <cwd>/private/<tenant>/, which no public route serves.
"""

import hashlib
import time
from pathlib import Path

from sqlalchemy.engine import Connection, Engine

from app.core.clock import now_local
from app.common.filters.errors import ApiError, bad_request, not_found
from app.common.interceptors.response import iso_utc
from app.common.pipes.upload_check import check_known_upload
from app.modules.users.repository import users_documents_repository as repo
from app.modules.users.entity.users_entity import (
    EXECUTABLE,
    EXTENSIONS,
    IMAGE_ONLY,
    IMAGES,
    KINDS,
    MAX_PER_KIND,
    MB,
    MULTIPLE,
    PREFIX,
    SAFE_EXTENSIONS,
    SAFE_TYPES,
)


def _assert_safe(filename: str, mime: str) -> None:
    extension = filename.split(".")[-1].lower()
    mime = mime.strip().lower()
    if not extension:
        raise bad_request("File extension is required")
    if extension in EXECUTABLE:
        raise bad_request(f"Executable file uploads are not allowed: .{extension}")
    if extension not in SAFE_EXTENSIONS:
        raise bad_request(f"Unsupported file extension: .{extension}")
    if mime and mime != "application/octet-stream" and mime not in SAFE_TYPES:
        raise bad_request(f"Unsupported file type: {mime}")


def _assert_file(kind: str, filename: str, mime: str, content: bytes) -> None:
    limit = (5 if kind in IMAGE_ONLY else 10) * MB
    if len(content) > limit:
        raise ApiError(413, f"The file is too large. The limit is {limit // MB} MB.")
    if not content:
        raise bad_request("The file is empty.")
    _assert_safe(filename, mime)
    check_known_upload(content, mime, filename)
    if kind in IMAGE_ONLY and mime not in IMAGES:
        raise bad_request("Upload a JPG, PNG or WebP image.")
    if mime not in IMAGES | {"application/pdf"}:
        raise bad_request("Upload a PDF, JPG, PNG or WebP file.")


def _physical(tenant_id: str, storage_path: str) -> Path | None:
    """The file behind a stored path, never outside the clinic's own folder."""
    if not storage_path.startswith(PREFIX):
        return None
    root = (Path.cwd() / "private" / tenant_id).resolve()
    path = (root / storage_path[len(PREFIX):].lstrip("/\\")).resolve()
    return path if path.is_relative_to(root) and path != root and path.is_file() else None


def _unlink(tenant_id: str, storage_path: str) -> None:
    path = _physical(tenant_id, storage_path)
    if path:
        path.unlink(missing_ok=True)


def _assert_staff(conn: Connection, tenant_id: str, user_id: str) -> None:
    if not repo.staff_exists(conn, tenant_id, user_id):
        raise not_found("User not found")


def _view(row) -> dict:
    return {
        "id": str(row["id"]), "kind": row["kind"], "fileName": row["name"] or "",
        "mimeType": row["mimeType"] or "", "size": int(row["size"] or 0),
        "uploadedAt": iso_utc(row["createdAt"]), "isVerified": row["isVerified"],
    }


def _storage_delta(conn: Connection, tenant_id: str, delta: int) -> None:
    if not delta:
        return
    latest = repo.latest_snapshot(conn, tenant_id)
    if not latest:
        return
    used = max(0.0, float(latest.storageUsedGb or 0) + delta / 1024 ** 3)
    repo.update_snapshot(conn, latest.id, f"{used:.6f}", now_local())


def list_documents(engine: Engine, tenant_id: str, user_id: str) -> list:
    with engine.connect() as conn:
        _assert_staff(conn, tenant_id, user_id)
        rows = repo.list_documents(conn, tenant_id, user_id)
        return [_view(row) for row in rows]


def upload(engine: Engine, tenant_id: str, user_id: str, kind: str, filename: str, mime: str,
           content: bytes) -> dict:
    if kind not in KINDS:
        raise bad_request("Unknown document type.")
    _assert_file(kind, filename, mime, content)
    params = {"t": tenant_id, "u": user_id, "kind": kind}
    with engine.connect() as conn:
        _assert_staff(conn, tenant_id, user_id)
        existing = repo.list_of_kind(conn, params)
    if kind in MULTIPLE and len(existing) >= MAX_PER_KIND:
        raise bad_request(f"Up to {MAX_PER_KIND} files can be kept for this document."
                          " Remove one first.")
    # The folder names come from the database's own form of the ids, not from the URL.
    tenant, user = tenant_id.lower(), user_id.lower()
    digest = hashlib.sha256(content + str(int(time.time() * 1000)).encode()).hexdigest()[:24]
    name = digest + EXTENSIONS.get(mime, "")
    directory = Path.cwd() / "private" / tenant / "staff-documents" / user
    directory.mkdir(parents=True, exist_ok=True)
    (directory / name).write_bytes(content)
    storage_path = f"{PREFIX}staff-documents/{user}/{name}"
    replaced = [] if kind in MULTIPLE else existing
    try:
        with engine.begin() as conn:
            file_id = repo.insert_file(conn, {
                **params, "name": filename[:255], "path": storage_path, "mime": mime,
                "size": len(content)})
            for old in replaced:
                repo.delete_rows(conn, old["id"], old["fileId"])
            document_id = repo.insert_document(conn, {**params, "file": file_id})
            _storage_delta(conn, tenant_id,
                           len(content) - sum(int(old["size"] or 0) for old in replaced))
            saved = repo.find_saved(conn, {**params, "id": document_id})
    except Exception:
        _unlink(tenant, storage_path)
        raise
    for old in replaced:
        if old["storagePath"]:
            _unlink(tenant, old["storagePath"])
    return _view(saved)


def _owned(conn: Connection, tenant_id: str, user_id: str, document_id: str):
    row = repo.find_owned(conn, tenant_id, user_id, document_id)
    if not row:
        raise not_found("Document not found.")
    return row


def open_document(engine: Engine, tenant_id: str, user_id: str, document_id: str):
    """(path, mime type, file name) of one of this member's documents."""
    with engine.connect() as conn:
        row = _owned(conn, tenant_id, user_id, document_id)
    path = _physical(tenant_id.lower(), row["storagePath"]) if row["storagePath"] else None
    if not path:
        raise not_found("Document file not found.")
    return path, row["mimeType"], row["name"]


def remove(engine: Engine, tenant_id: str, user_id: str, document_id: str) -> dict:
    with engine.begin() as conn:
        row = _owned(conn, tenant_id, user_id, document_id)
        repo.delete_rows(conn, row["id"], row["fileId"])
        _storage_delta(conn, tenant_id, -int(row["size"] or 0))
    if row["storagePath"]:
        _unlink(tenant_id.lower(), row["storagePath"])
    return {"id": str(row["id"])}

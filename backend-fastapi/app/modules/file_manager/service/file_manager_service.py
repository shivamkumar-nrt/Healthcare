"""The tenant media library: folders, and files under <cwd>/public/<tenantId>/uploads/."""

import hashlib
import io
import os
import re
from datetime import datetime
from pathlib import Path

from sqlalchemy.engine import Connection, Engine
from sqlalchemy.exc import IntegrityError, SQLAlchemyError

from app.core import storage
from app.common.guards.auth import User
from app.common.filters.errors import ApiError, bad_request, not_found
from app.common.guards.permissions import assert_permission
from app.common.interceptors.response import iso_utc
from app.common.pipes.upload_check import check_known_upload
from app.modules.file_manager.repository import file_manager_repository as repo
from app.modules.file_manager.entity.file_manager_entity import MAX_FILE_BYTES, META_KEYS, PERMISSIONS


def assert_may(conn: Connection, user: User, action: str) -> None:
    """Any one of the listed permissions; the last refusal is the one reported."""
    admin, tenant = PERMISSIONS[action]
    space, names = ("admin", admin) if user.type == "ADMIN" else ("tenant", tenant)
    for name in names:
        try:
            assert_permission(conn, user.id, user.type, f"{space}:asset:{name}", user.tenant_id)
            return
        except ApiError as error:
            refusal = error
    raise refusal


def _folder_response(row) -> dict:
    return {
        "id": str(row["id"]), "name": row["name"],
        "parentId": None if row["parentId"] is None else str(row["parentId"]),
        "description": row["description"], "createdAt": iso_utc(row["createdAt"]),
    }


def _file_response(row) -> dict:
    return {
        "id": str(row["id"]),
        "folderId": None if row["folderId"] is None else str(row["folderId"]),
        "name": row["name"], "url": row["storagePath"], "type": row["mimeType"],
        "size": int(row["size"]), "uploadedAt": iso_utc(row["createdAt"]),
        "title": row["title"], "alt": row["alt"], "caption": row["caption"],
        "description": row["description"],
    }


def _find_folder(conn: Connection, user: User, folder_id, missing: str = "Folder not found"):
    row = repo.find_folder(conn, user.tenant_id, folder_id)
    if not row:
        raise not_found(missing)
    return row


def _find_file(conn: Connection, user: User, file_id: str):
    row = repo.find_file(conn, user.tenant_id, file_id)
    if not row:
        raise not_found("File not found")
    return row


def list_items(engine: Engine, user: User, folder_id: str | None, include_all: bool) -> dict:
    with engine.connect() as conn:
        assert_may(conn, user, "read")
        if folder_id:
            _find_folder(conn, user, folder_id)
        folders = [_folder_response(r) for r in
                   repo.list_folders(conn, user.tenant_id, folder_id, include_all)]
        files = [_file_response(r) for r in
                 repo.list_files(conn, user.tenant_id, folder_id, include_all)]
    return {"folders": folders, "files": files}


def _slugify(value: str) -> str:
    return re.sub(r"(^-|-$)", "", re.sub(r"[^a-z0-9]+", "-", value.strip().lower()))[:120]


def create_folder(engine: Engine, user: User, dto: dict) -> dict:
    with engine.begin() as conn:
        assert_may(conn, user, "create")
        parent = dto.get("parentId")
        if parent:
            _find_folder(conn, user, parent, "Parent folder not found")
        name = dto["name"].strip()
        taken = repo.folder_name_taken(conn, user.tenant_id, name, parent)
        if taken:
            raise bad_request("A folder with this name already exists in the selected location")
        description = dto.get("description")
        row = repo.insert_folder(conn, {
            "tenant": user.tenant_id, "parent": parent, "name": name,
            "slug": _slugify(dto["name"]),
            "description": (description or "").strip() or None})
    return _folder_response(row)


def _folder_path(conn: Connection, user: User, folder_id) -> str:
    segments: list[str] = []
    while folder_id:
        row = _find_folder(conn, user, folder_id, "Folder path is invalid")
        segments.insert(0, row["slug"] or _slugify(row["name"]))
        folder_id = row["parentId"]
    return "/".join(segments)


def _cms_image(content: bytes, name: str, mime_type: str, extension: str):
    """(content, extension, mime type, display name) of a website image."""
    if mime_type.lower() not in ("image/jpeg", "image/png", "image/webp") and extension not in (
            "jpg", "jpeg", "png", "webp"):
        raise bad_request("CMS image uploads must be JPEG, PNG, or WebP files")
    invalid = bad_request("Invalid CMS image upload")
    try:
        from PIL import Image, ImageOps
    except ImportError:
        # Without an image library the picture is kept as sent, not converted to WebP.
        magic = content.startswith((b"\x89PNG\r\n\x1a\n", b"\xff\xd8\xff")) or (
            content[:4] == b"RIFF" and content[8:12] == b"WEBP")
        if not magic:
            raise invalid from None
        return content, extension, mime_type or "application/octet-stream", name
    try:
        image = ImageOps.exif_transpose(Image.open(io.BytesIO(content)))
        image.thumbnail((1920, image.height))
        out = io.BytesIO()
        image.save(out, "WEBP", quality=82)
    except Exception as error:
        raise invalid from error
    stem = name[: -len(extension) - 1] if name.lower().endswith(f".{extension}") else name
    return out.getvalue(), "webp", "image/webp", f"{stem or 'image'}.webp"


def _storage_delta(engine: Engine, tenant_id: str, delta_bytes: int) -> None:
    if not delta_bytes:
        return
    delta = delta_bytes / 1024**3
    with engine.begin() as conn:
        row = repo.latest_usage_snapshot(conn, tenant_id)
        used = max(0.0, delta + (float(row["storageUsedGb"] or 0) if row else 0))
        params = {"used": f"{used:.6f}", "at": datetime.now(), "tenant": tenant_id}
        if row:
            repo.update_usage_snapshot(conn, {**params, "id": row["id"]})
        else:
            repo.insert_usage_snapshot(conn, params)


def upload(engine: Engine, user: User, filename: str, mime_type: str, content: bytes,
           fields: dict) -> dict:
    with engine.connect() as conn:
        assert_may(conn, user, "create")
        storage.assert_safe_upload(filename, mime_type)
        folder_id, folder_path = None, ""
        if fields.get("folderId"):
            folder_id = str(_find_folder(conn, user, fields["folderId"])["id"])
            folder_path = _folder_path(conn, user, folder_id)
    if len(content) > MAX_FILE_BYTES:
        raise ApiError(500, "Internal server error")
    check_known_upload(content, mime_type, filename)
    extension = filename.split(".")[-1].lower() or "bin"
    name, mime = filename, mime_type or "application/octet-stream"
    if fields.get("purpose") == "cms":
        content, extension, mime, name = _cms_image(content, filename, mime_type, extension)
    stored = f"{hashlib.sha256(content).hexdigest()[:20]}.{extension}"
    directory = storage.public_dir() / user.tenant_id / "uploads" / folder_path
    target = directory / stored
    try:
        directory.mkdir(parents=True, exist_ok=True)
        target.write_bytes(content)
    except OSError as error:
        raise ApiError(
            500, f'Could not save "{name}" because upload storage is not writable.') from error
    path = f"/public/uploads/{folder_path}/{stored}" if folder_path else f"/public/uploads/{stored}"
    try:
        with engine.begin() as conn:
            row = repo.insert_file(conn, {
                "tenant": user.tenant_id, "folder": folder_id, "name": name, "path": path,
                "mime": mime, "size": len(content)})
    except IntegrityError as error:
        if getattr(error.orig, "pgcode", None) == "23505":
            raise ApiError(409, f'"{name}" already exists in this folder.') from error
        target.unlink(missing_ok=True)
        raise ApiError(
            500, f'Could not save metadata for "{name}". Please try again.') from error
    except SQLAlchemyError as error:
        target.unlink(missing_ok=True)
        raise ApiError(
            500, f'Could not save metadata for "{name}". Please try again.') from error
    try:
        _storage_delta(engine, user.tenant_id, len(content))
    except SQLAlchemyError as error:
        raise ApiError(500, f'"{name}" uploaded, but storage usage could not be updated.'
                            " Please contact support.") from error
    return _file_response(row)


def get_file(engine: Engine, user: User, file_id: str) -> dict:
    with engine.connect() as conn:
        assert_may(conn, user, "read")
        return _file_response(_find_file(conn, user, file_id))


def update_metadata(engine: Engine, user: User, file_id: str, dto: dict) -> dict:
    with engine.begin() as conn:
        assert_may(conn, user, "update")
        row = dict(_find_file(conn, user, file_id))
        changes = {}
        for key in META_KEYS:
            if key in dto:
                value = dto[key].strip() or None  # null fails here, as it does in NestJS
                if value != row[key]:
                    changes[key] = value
        if changes:
            repo.update_file(conn, file_id, changes)
    return _file_response({**row, **changes})


def _physical(tenant_id: str, relative: str) -> Path | None:
    """Where a stored path lands on disk; None when it would leave the tenant's uploads."""
    root = storage.public_dir() / tenant_id / "uploads"
    path = Path(os.path.normpath(root / relative.lstrip("/\\")))
    return path if path.is_relative_to(Path(os.path.normpath(root))) else None


def delete_file(engine: Engine, user: User, file_id: str) -> dict:
    with engine.begin() as conn:
        assert_may(conn, user, "delete")
        row = _find_file(conn, user, file_id)
        path = _physical(user.tenant_id, row["storagePath"].replace("/public/uploads/", "", 1))
        if path and path.is_file():
            path.unlink()
        repo.delete_file(conn, file_id)
    _storage_delta(engine, user.tenant_id, -int(row["size"]))
    return {"deleted": True}


def _stored_file(tenant_id: str, storage_path: str) -> Path | None:
    normalized = storage_path.strip().replace("\\", "/")
    for marker in ("/public/uploads/", "public/uploads/", "/uploads/", "uploads/"):
        if marker in normalized:
            relative = normalized.split(marker, 1)[1].lstrip("/")
            return _physical(tenant_id, relative) if relative else None
    return None


def delete_folder(engine: Engine, user: User, folder_id: str) -> dict:
    with engine.connect() as conn:
        assert_may(conn, user, "delete")
        _find_folder(conn, user, folder_id)
        files = repo.tree_files(conn, user.tenant_id, folder_id)
    orphans = []
    for row in files:
        path = _stored_file(user.tenant_id, row["storagePath"])
        if not path or not path.exists():
            orphans.append(row)
    if orphans:
        with engine.begin() as conn:
            repo.delete_files(conn, user.tenant_id, [row["id"] for row in orphans])
        _storage_delta(engine, user.tenant_id, -sum(int(row["size"] or 0) for row in orphans))
    if len(files) > len(orphans):
        raise bad_request("Folder is not empty")
    with engine.begin() as conn:
        repo.delete_folder(conn, folder_id)
    return {"deleted": True}

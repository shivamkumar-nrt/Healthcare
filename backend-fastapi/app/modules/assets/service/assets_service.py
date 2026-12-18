"""Tenant file upload and delivery from <cwd>/public/<tenantId>/."""

import os.path
from pathlib import Path

from fastapi import Request
from sqlalchemy.engine import Engine

from app.core import storage
from app.common.guards.auth import User
from app.common.filters.errors import bad_request, forbidden, not_found
from app.common.guards.permissions import assert_permission
from app.common.guards.tenancy import resolve_subdomain
from app.common.pipes.upload_check import check_known_upload
from app.modules.assets.repository import assets_repository as repo
from app.modules.assets.entity.assets_entity import CONTENT_TYPES, MAX_FILE_BYTES


def assert_may_upload(engine: Engine, user: User) -> None:
    namespace = "admin" if user.type == "ADMIN" else "tenant"
    with engine.connect() as conn:
        assert_permission(conn, user.id, user.type, f"{namespace}:asset:create", user.tenant_id)


async def read_file(request: Request) -> tuple[str, str, bytes]:
    """The first file of the multipart body. NestJS keeps the first 10 MB of a larger one
    and reports success."""
    if not request.headers.get("content-type", "").startswith("multipart/"):
        raise bad_request("Request is not multipart")
    form = await request.form()
    for _, part in form.multi_items():
        if getattr(part, "filename", None):
            content = await part.read(MAX_FILE_BYTES)
            return part.filename, part.content_type or "", content
    raise bad_request("No file uploaded")


def _slug(request: Request) -> str:
    found = resolve_subdomain(request, request.app.state.settings.root_domains)
    return "admin" if found is None else found


def _tenant_by_slug(engine: Engine, slug: str) -> str | None:
    with engine.connect() as conn:
        found = repo.tenant_id_by_slug(conn, slug)
    return None if found is None else str(found)


def upload(request: Request, user: User, filename: str, mime_type: str, content: bytes) -> dict:
    tenant_id = _tenant_by_slug(request.app.state.engine, _slug(request))
    if tenant_id is None:
        raise bad_request("Tenant not found for upload context")
    if tenant_id != user.tenant_id:
        raise forbidden("Tenant upload policy violation")
    storage.assert_safe_upload(filename, mime_type)
    check_known_upload(content, mime_type, filename)
    return {"url": storage.save_upload(filename, mime_type, content, tenant_id)}


def _stream_tenant(request: Request, user: User | None) -> str:
    engine = request.app.state.engine
    if user and user.tenant_id:
        return user.tenant_id
    asked = request.query_params.getlist("tenantId")
    wanted = asked[0].strip() if len(asked) == 1 else ""
    if wanted and user and user.type == "PATIENT":
        with engine.connect() as conn:
            linked = repo.patient_linked(conn, user.id, wanted)
        if not linked:
            raise forbidden("Patient asset access denied")
        return wanted
    tenant_id = _tenant_by_slug(engine, _slug(request))
    if tenant_id is None:
        raise not_found("Tenant not found")
    return tenant_id


def locate(request: Request, user: User | None, folder: str, filename: str) -> tuple[Path, str]:
    tenant_id = _stream_tenant(request, user)
    relative = os.path.normpath(filename) if filename else "."
    while relative.startswith(("../", "..\\")):
        relative = relative[3:]
    # NestJS checks only the file part, so a folder of ".." would reach other tenants' files.
    if ".." in relative or ".." in folder or "\\" in folder or os.path.isabs(relative):
        raise bad_request("Invalid asset path")
    root = storage.public_dir() / tenant_id
    path = root / folder / relative.lstrip("/\\")
    if not path.resolve().is_relative_to(root.resolve()) or not path.is_file():
        raise not_found("Asset not found")
    extension = relative.split(".")[-1].lower()
    return path, CONTENT_TYPES.get(extension, "application/octet-stream")

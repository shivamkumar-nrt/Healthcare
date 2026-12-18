"""File manager controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import check
from app.common.filters.errors import bad_request
from app.common.guards.permission_guard import require_permission
from app.core.query import query_object
from app.common.interceptors.response import success
from app.core.tenant_context import with_tenant
from app.common.pipes.validation import read_json
from app.modules.file_manager.service import file_manager_service as service
from app.modules.file_manager.dto.file_manager_dto import FOLDER_FIELDS, LIST_FIELDS, META_FIELDS
from app.modules.file_manager.entity.file_manager_entity import MAX_FILE_BYTES


def _guard(*actions: tuple[str, str]):
    return with_tenant(require_permission(*(f"{s}:asset:{a}" for s, a in actions)))


READ = _guard(("admin", "read"), ("admin", "create"), ("tenant", "read"), ("tenant", "create"))
CREATE = _guard(("admin", "create"), ("tenant", "create"))
UPDATE = _guard(("admin", "update"), ("admin", "edit"), ("admin", "create"),
                ("tenant", "update"), ("tenant", "create"))
DELETE = _guard(("admin", "delete"), ("admin", "create"), ("tenant", "delete"),
                ("tenant", "create"))

router = APIRouter(prefix="/api/v1/file-manager", tags=["file-manager"])


@router.get("/items")
def list_items(request: Request, user: User = Depends(READ)):
    query = check(query_object(request), LIST_FIELDS)
    data = service.list_items(request.app.state.engine, user, query.get("folderId"),
                              query.get("includeAll") == "true")
    return success(data, "Media items retrieved successfully")


@router.post("/folders", status_code=201)
async def create_folder(request: Request, user: User = Depends(CREATE)):
    dto = check(await read_json(request), FOLDER_FIELDS)
    data = await run_in_threadpool(
        service.create_folder, request.app.state.engine, user, dto)
    return success(data, "Folder created successfully")


@router.delete("/folders/{folder_id}")
def delete_folder(folder_id: str, request: Request, user: User = Depends(DELETE)):
    data = service.delete_folder(request.app.state.engine, user, folder_id)
    return success(data, "Folder deleted successfully")


@router.post("/files/upload", status_code=201)
async def upload(request: Request, user: User = Depends(CREATE)):
    if not request.headers.get("content-type", "").startswith("multipart/"):
        raise bad_request("Request is not multipart")
    form = await request.form()
    file, fields, repeated = None, {}, set()
    for key, part in form.multi_items():
        if isinstance(part, str):
            if key in fields:
                repeated.add(key)  # a repeated field has no single value, so it is ignored
            fields[key] = part
        elif file is None and part.filename:
            file = part
    if file is None:
        raise bad_request("No file uploaded")
    content = await file.read(MAX_FILE_BYTES + 1)
    data = await run_in_threadpool(
        service.upload, request.app.state.engine, user, file.filename, file.content_type or "",
        content, {k: v for k, v in fields.items() if k not in repeated})
    return success(data, "File uploaded successfully")


@router.get("/files/{file_id}")
def get_file(file_id: str, request: Request, user: User = Depends(READ)):
    data = service.get_file(request.app.state.engine, user, file_id)
    return success(data, "File retrieved successfully")


@router.patch("/files/{file_id}/meta")
async def update_metadata(file_id: str, request: Request, user: User = Depends(UPDATE)):
    dto = check(await read_json(request), META_FIELDS)
    data = await run_in_threadpool(
        service.update_metadata, request.app.state.engine, user, file_id, dto)
    return success(data, "File metadata updated successfully")


@router.delete("/files/{file_id}")
def delete_file(file_id: str, request: Request, user: User = Depends(DELETE)):
    data = service.delete_file(request.app.state.engine, user, file_id)
    return success(data, "File deleted successfully")

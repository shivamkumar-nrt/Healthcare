"""Users controller: HTTP routes only. Logic lives in service.py and its siblings."""

import re
from urllib.parse import quote

from fastapi import APIRouter, Depends, Request
from fastapi.responses import FileResponse
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User, is_uuid
from app.core.dto import Field, check, uuid_value
from app.common.filters.errors import ApiError, bad_request
from app.common.guards.permission_guard import require_permission
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.common.guards.route_throttle import throttled
from app.common.pipes.validation import read_json
from app.modules.users.service import users_service as service
from app.modules.users.service import users_documents_service as documents
from app.modules.users.dto.users_s_dto import CREATE_USER, UPDATE_STATUS, UPDATE_USER

READ = require_permission("admin:user:read", "tenant:staff:read")
CREATE = require_permission("admin:user:create", "tenant:staff:create")
UPDATE = require_permission("admin:user:update", "admin:user:edit", "tenant:staff:update")
DELETE = require_permission("admin:user:delete", "tenant:staff:delete")
SESSIONS_READ = require_permission("tenant:staff:read")
_SESSIONS_UPDATE = require_permission("tenant:staff:update")
_SESSIONS_LIMIT = throttled(20, 900)
_MAX_UPLOAD = 10 * 1024 * 1024


def SESSIONS_UPDATE(request: Request) -> User:
    """This route's own limit instead of the global one, then the usual guards."""
    _SESSIONS_LIMIT(request)
    return _SESSIONS_UPDATE(request, None)


router = APIRouter(prefix="/api/v1/users", tags=["users"])


def _tenant(user: User) -> str:
    if not user.tenant_id:
        raise bad_request("Authenticated user does not belong to a tenant.")
    return user.tenant_id


def _params(user: User, **values) -> None:
    """The route's params DTO, then the tenant context the controller builds."""
    names = {"sessionId": "sessionId", "user_id": "id"}
    fields = {names[key]: Field(*uuid_value(names[key])) for key in values}
    check({names[key]: value for key, value in values.items()}, fields)
    _tenant(user)


def _pipe(*values: str) -> None:
    """ParseUUIDPipe."""
    if not all(is_uuid(value) for value in values):
        raise bad_request("Validation failed (uuid is expected)")


@router.get("/meta/roles")
def meta_roles(request: Request, user: User = Depends(READ)):
    _tenant(user)
    data = service.assignable_roles(request.app.state.engine, user)
    return success(data, "Assignable roles retrieved successfully")


@router.get("/meta/departments")
def meta_departments(request: Request, user: User = Depends(READ)):
    _tenant(user)
    data = service.assignable_departments(request.app.state.engine, user)
    return success(data, "Assignable departments retrieved successfully")


@router.get("/meta/branches")
def meta_branches(request: Request, user: User = Depends(READ)):
    _tenant(user)
    data = service.assignable_branches(request.app.state.engine, user)
    return success(data, "Assignable branches retrieved successfully")


@router.get("")
def list_users(request: Request, user: User = Depends(READ)):
    _tenant(user)
    rows, meta, links = service.list_users(request.app.state.engine, user, parse_query(request))
    return paginated(rows, meta, links, "Users retrieved successfully")


@router.get("/{user_id}")
def get_user(user_id: str, request: Request, user: User = Depends(READ)):
    _params(user, user_id=user_id)
    data = service.get_user(request.app.state.engine, user, user_id)
    return success(data, "User retrieved successfully")


@router.get("/{user_id}/sessions")
def list_sessions(user_id: str, request: Request, user: User = Depends(SESSIONS_READ)):
    _params(user, user_id=user_id)
    rows, meta, links = service.list_sessions(
        request.app.state.engine, user, user_id, parse_query(request))
    return paginated(rows, meta, links, "Sessions retrieved successfully")


@router.delete("/{user_id}/sessions")
def revoke_sessions(user_id: str, request: Request, user: User = Depends(SESSIONS_UPDATE)):
    _params(user, user_id=user_id)
    data = service.revoke_sessions(request.app.state.engine, user, request, user_id)
    return success(data, "Sessions signed out")


@router.delete("/{user_id}/sessions/{session_id}")
def revoke_session(user_id: str, session_id: str, request: Request,
                   user: User = Depends(SESSIONS_UPDATE)):
    _params(user, sessionId=session_id, user_id=user_id)
    data = service.revoke_session(request.app.state.engine, user, request, user_id, session_id)
    return success(data, "Session signed out")


@router.post("", status_code=201)
async def create_user(request: Request, user: User = Depends(CREATE)):
    dto = check(await read_json(request), CREATE_USER)
    _tenant(user)
    data = await run_in_threadpool(
        service.create_user, request.app.state.engine, user, request, dto)
    return success(data, "User created successfully")


@router.put("/{user_id}")
async def update_user(user_id: str, request: Request, user: User = Depends(UPDATE)):
    check({"id": user_id}, {"id": Field(*uuid_value("id"))})
    dto = check(await read_json(request), UPDATE_USER)
    _tenant(user)
    data = await run_in_threadpool(
        service.update_user, request.app.state.engine, user, request, user_id, dto)
    return success(data, "User updated successfully")


@router.patch("/{user_id}/status")
async def update_status(user_id: str, request: Request, user: User = Depends(UPDATE)):
    check({"id": user_id}, {"id": Field(*uuid_value("id"))})
    dto = check(await read_json(request), UPDATE_STATUS)
    _tenant(user)
    data = await run_in_threadpool(
        service.update_status, request.app.state.engine, user, request, user_id,
        dto["isActive"])
    return success(data, "User status updated successfully")


@router.delete("/{user_id}")
def delete_user(user_id: str, request: Request, user: User = Depends(DELETE)):
    _params(user, user_id=user_id)
    data = service.delete_user(request.app.state.engine, user, request, user_id)
    return success(data, "User deleted successfully")


@router.get("/{user_id}/documents")
def list_documents(user_id: str, request: Request, user: User = Depends(READ)):
    _pipe(user_id)
    data = documents.list_documents(request.app.state.engine, _tenant(user), user_id)
    return success(data, "Documents retrieved")


async def _read_upload(request: Request) -> tuple[str, str, bytes]:
    """One file under 10 MB and at most five text fields, as fastify's limits allow."""
    if not request.headers.get("content-type", "").startswith("multipart/"):
        raise bad_request("Request is not multipart")
    form = await request.form()
    found, fields = None, 0
    for _, part in form.multi_items():
        if isinstance(part, str):
            fields += 1
            if fields > 5:
                raise ApiError(500, "Internal server error")  # "reach fields limit"
            continue
        if found:  # fastify's own error is not an HttpException, so NestJS answers 500
            raise ApiError(500, "Internal server error")
        content = await part.read(_MAX_UPLOAD + 1)
        if len(content) > _MAX_UPLOAD:
            raise ApiError(413, "The file is too large. The limit is 10 MB.")
        # busboy reads a filename as latin1 and keeps only its last path part.
        name = re.split(r"[/\\]", (part.filename or "").encode().decode("latin-1"))[-1]
        mime = (part.content_type or "text/plain").split(";")[0].strip().lower()
        found = (name, mime, content)
    if not found:
        raise bad_request("No file uploaded")
    return found


@router.post("/{user_id}/documents/{kind}", status_code=201)
async def upload_document(user_id: str, kind: str, request: Request,
                          user: User = Depends(UPDATE)):
    _pipe(user_id)
    tenant_id = _tenant(user)
    filename, mime, content = await _read_upload(request)
    data = await run_in_threadpool(
        documents.upload, request.app.state.engine, tenant_id, user_id, kind, filename, mime,
        content)
    return success(data, "Document uploaded")


@router.get("/{user_id}/documents/{document_id}/file")
def open_document(user_id: str, document_id: str, request: Request,
                  user: User = Depends(READ)):
    _pipe(user_id, document_id)
    path, mime, name = documents.open_document(
        request.app.state.engine, _tenant(user), user_id, document_id)
    return FileResponse(path, media_type=mime, headers={
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": f'inline; filename="{quote(name, safe="!~*()" + chr(39))}"',
    })


@router.delete("/{user_id}/documents/{document_id}")
def remove_document(user_id: str, document_id: str, request: Request,
                    user: User = Depends(UPDATE)):
    _pipe(user_id, document_id)
    data = documents.remove(request.app.state.engine, _tenant(user), user_id, document_id)
    return success(data, "Document removed")

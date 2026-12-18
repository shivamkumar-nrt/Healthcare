import math
from urllib.parse import quote

from fastapi import APIRouter, Depends, Request
from fastapi.responses import FileResponse
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile

from app.core import dto
from app.common.guards.auth import User
from app.common.filters.errors import ApiError, bad_request
from app.common.guards.permission_guard import require_permission
from app.core.nest_rules import params_dto
from app.common.interceptors.response import success
from app.common.guards.tenancy import resolve_subdomain
from app.common.guards.throttle import Throttle, tracker
from app.common.pipes.validation import read_json
from app.modules.staff_invites.dto import staff_invites_dto as schema
from app.modules.staff_invites.service import staff_invites_service as service
from app.modules.staff_invites.service import staff_invites_documents_service as documents
from app.modules.staff_invites.entity.staff_invites_entity import MAX_UPLOAD
from app.modules.staff_invites.service.staff_invites_members_service import Actor

CAN_INVITE = require_permission("admin:user:create", "tenant:staff:create")
CAN_UPDATE = require_permission("admin:user:update", "admin:user:edit", "tenant:staff:update")

router = APIRouter(prefix="/api/v1", tags=["staff-invites"])


def _actor(request: Request, user: User) -> Actor:
    if not user.tenant_id:
        raise bad_request("Authenticated user does not belong to a tenant.")
    return Actor.of(request, user)


async def _body(request: Request, fields: dict) -> dict:
    return dto.check(await read_json(request), fields)


@router.post("/users/invite", status_code=201)
async def invite(request: Request, user: User = Depends(CAN_INVITE)):
    body = await _body(request, schema.INVITE)
    data = await run_in_threadpool(
        service.invite, request.app.state.engine, _actor(request, user), body)
    return success(data, "Staff member invited")


@router.put("/users/{user_id}/invite")
async def update_invite(user_id: str, request: Request, user: User = Depends(CAN_UPDATE)):
    body = await _body(request, schema.INVITE)
    params_dto(id=user_id)
    data = await run_in_threadpool(
        service.update_invite, request.app.state.engine, _actor(request, user), user_id, body)
    return success(data, "Invited staff member updated")


@router.post("/users/{user_id}/invite/resend", status_code=201)
def resend(user_id: str, request: Request, user: User = Depends(CAN_INVITE)):
    params_dto(id=user_id)
    data = service.resend(request.app.state.engine, _actor(request, user), user_id)
    return success(data, "Onboarding link resent")


@router.post("/users/{user_id}/onboarding/approve", status_code=201)
def approve(user_id: str, request: Request, user: User = Depends(CAN_UPDATE)):
    params_dto(id=user_id)
    data = service.approve(request.app.state.engine, _actor(request, user), user_id)
    return success(data, "Onboarding approved")


@router.post("/users/{user_id}/onboarding/request-correction", status_code=201)
async def request_correction(user_id: str, request: Request, user: User = Depends(CAN_UPDATE)):
    body = await _body(request, schema.REVIEW_NOTE)
    params_dto(id=user_id)
    data = await run_in_threadpool(
        service.request_correction, request.app.state.engine, _actor(request, user), user_id,
        body["note"])
    return success(data, "Onboarding sent back for correction")


@router.post("/users/{user_id}/onboarding/reject", status_code=201)
async def reject(user_id: str, request: Request, user: User = Depends(CAN_UPDATE)):
    body = await _body(request, schema.REVIEW_NOTE)
    params_dto(id=user_id)
    data = await run_in_threadpool(
        service.reject, request.app.state.engine, _actor(request, user), user_id, body["note"])
    return success(data, "Onboarding rejected")


def _limit(name: str, limit: int):
    """@Throttle per 15 minutes on the public link routes."""
    def dependency(request: Request) -> None:
        state = request.app.state
        if not hasattr(state, "onboarding_throttles"):
            state.onboarding_throttles = {}
        throttle = state.onboarding_throttles.setdefault(name, Throttle(limit, 900))
        wait = throttle.hit(tracker(request))
        if wait is None:
            return
        amount, unit = (max(1, wait), "second") if wait < 60 else (math.ceil(wait / 60), "minute")
        plural = "" if amount == 1 else "s"
        raise ApiError(
            429, f"Too many attempts. Please wait {amount} {unit}{plural} and try again.",
            {"Retry-After": str(wait)})

    return Depends(dependency)


def _slug(request: Request) -> str | None:
    return resolve_subdomain(request, request.app.state.settings.root_domains)


def _member(request: Request, token: str) -> tuple:
    link = service.resolve_link(request.app.state.engine, token, _slug(request))
    return request.app.state.engine, link["tenantId"], link["userId"]


@router.post("/staff-onboarding/documents/list", dependencies=[_limit("list", 60)])
async def list_documents(request: Request):
    body = await _body(request, schema.TOKEN)
    data = await run_in_threadpool(
        lambda: documents.listing(*_member(request, body["token"])))
    return success(data, "Documents retrieved")


async def _read_upload(request: Request) -> tuple[dict, str, str, bytes]:
    """(fields, file name, mime type, bytes); the body is capped before it is parsed."""
    if not request.headers.get("content-type", "").lower().startswith("multipart"):
        raise bad_request("Request is not multipart")
    too_large = ApiError(413, "The file is too large. The limit is 10 MB.")
    chunks, size = [], 0
    async for chunk in request.stream():
        size += len(chunk)
        if size > MAX_UPLOAD + 64 * 1024:
            raise too_large
        chunks.append(chunk)
    request._body = b"".join(chunks)  # lets form() parse what was just read
    fields, found = {}, None
    async with request.form() as form:
        for key, value in form.multi_items():
            if not isinstance(value, UploadFile):
                fields[key] = value
            elif found is None:
                data = await value.read()
                if len(data) > MAX_UPLOAD:
                    raise too_large
                found = (value.filename or "", value.content_type or "", data)
    if not found:
        raise bad_request("No file uploaded")
    return (fields, *found)


@router.post("/staff-onboarding/documents/upload", dependencies=[_limit("upload", 30)])
async def upload_document(request: Request):
    fields, name, mime_type, data = await _read_upload(request)

    def store():
        engine, tenant_id, user_id = _member(request, fields.get("token", ""))
        return documents.upload(engine, tenant_id, user_id, fields.get("kind", ""), name,
                                mime_type, data)

    return success(await run_in_threadpool(store), "Document uploaded")


@router.post("/staff-onboarding/documents/file", dependencies=[_limit("file", 60)])
async def open_document(request: Request):
    body = await _body(request, schema.DOCUMENT)
    path, mime_type, name = await run_in_threadpool(
        lambda: documents.open_file(*_member(request, body["token"]), body["documentId"]))
    return FileResponse(path, headers={
        "Content-Type": mime_type,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Disposition": f"inline; filename=\"{quote(name, safe=chr(39) + '!()*')}\"",
    })


@router.post("/staff-onboarding/documents/delete", dependencies=[_limit("delete", 30)])
async def delete_document(request: Request):
    body = await _body(request, schema.DOCUMENT)
    data = await run_in_threadpool(
        lambda: documents.remove(*_member(request, body["token"]), body["documentId"]))
    return success(data, "Document removed")


@router.post("/staff-onboarding/session", dependencies=[_limit("session", 30)])
async def onboarding_session(request: Request):
    body = await _body(request, schema.TOKEN)
    data = await run_in_threadpool(
        service.session, request.app.state.engine, body["token"], _slug(request))
    return success(data, "Onboarding form loaded")


@router.post("/staff-onboarding/save", dependencies=[_limit("save", 30)])
async def save_progress(request: Request):
    body = await _body(request, schema.SAVE)
    data = await run_in_threadpool(
        service.save, request.app.state.engine, body, _slug(request))
    return success(data, "Progress saved")


@router.post("/staff-onboarding/submit", dependencies=[_limit("submit", 10)])
async def submit_onboarding(request: Request):
    body = await _body(request, schema.SUBMIT)
    data = await run_in_threadpool(
        service.submit, request.app.state.engine, body, _slug(request))
    return success(data, "Onboarding submitted")

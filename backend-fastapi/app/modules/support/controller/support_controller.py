"""Support tickets controller: the clinic's desk, the platform's, and the patient portal's."""

import math

from fastapi import APIRouter, Depends, Request, WebSocket
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User, authenticate
from app.core.dto import Field, check, faults, humanize, uuid_value
from app.common.filters.errors import ApiError, bad_request, forbidden, unauthorized
from app.common.guards.permission_guard import require_permission
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.core.tenant_context import with_tenant
from app.common.guards.throttle import Throttle, enforce_throttle, tracker
from app.common.pipes.validation import read_json
from app.modules.support.service import support_service as service
from app.modules.support.service import support_realtime_service as realtime
from app.modules.support.dto.support_dto import (
    ADMIN_TICKET_FIELDS, MAX_FILE_BYTES, MESSAGE_FIELDS, PATIENT_MESSAGE_FIELDS,
    PATIENT_TICKET_FIELDS, TICKET_FIELDS, UPDATE_FIELDS)

def _permission(action: str):
    return with_tenant(require_permission(
        f"admin:support_ticket:{action}", f"tenant:support_ticket:{action}"))


def _admin(action: str):
    return with_tenant(require_permission(f"admin:support_ticket:{action}"))


def _js_string(value) -> str:
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value)


async def _payload(request: Request) -> tuple[dict, list]:
    """Fields (all text) and files of a multipart or JSON body."""
    content_type = request.headers.get("content-type", "").split(";")[0].strip().lower()
    if content_type == "application/x-www-form-urlencoded":
        form = await request.form()
        return {k: form[k] for k in form if len(form.getlist(k)) == 1}, []
    if content_type == "text/plain":
        return {}, []
    if not content_type.startswith("multipart/"):
        body = await read_json(request)
        if isinstance(body, list):
            body = {str(i): v for i, v in enumerate(body)}
        elif not isinstance(body, dict):
            body = {}
        return {k: _js_string(v) for k, v in body.items()
                if isinstance(v, (str, int, float))}, []
    fields, files = {}, []
    form = await request.form()
    for name, part in form.multi_items():
        if isinstance(part, str):
            fields[name] = part
            continue
        if not part.filename:
            continue
        data = await part.read(MAX_FILE_BYTES + 1)
        if len(data) > MAX_FILE_BYTES:
            # fastify refuses it inside the service, which NestJS reports as a crash
            raise ApiError(500, "Internal server error")
        files.append({"fileName": part.filename,
                      "mimeType": part.content_type or "application/octet-stream",
                      "content": data})
    return fields, files


def _validate(fields: dict, rules: dict) -> dict:
    """The service's own validateSync: one message, every fault joined."""
    body = dict(fields)
    if "isInternal" in body:
        body["isInternal"] = body["isInternal"] == "true"
    messages = faults(body, rules)
    if messages:
        raise bad_request(humanize(", ".join(messages)))
    return body


def _trimmed(body):
    if not isinstance(body, dict):
        return body
    return {k: v.strip() if k in ("subject", "message") and isinstance(v, str) else v
            for k, v in body.items()}


router = APIRouter()
tickets = APIRouter(prefix="/api/v1/support/tickets", tags=["support"])
admin = APIRouter(prefix="/api/v1/support/admin/tickets", tags=["support-admin"])
portal = APIRouter(prefix="/api/v1/patient-portal/support/tickets", tags=["patient-support"])


@tickets.get("")
def list_tickets(request: Request, user: User = Depends(_permission("read"))):
    rows, meta, links = service.list_tickets(
        request.app.state.engine, user, parse_query(request))
    return paginated(rows, meta, links, "Support tickets retrieved successfully")


@tickets.get("/export")
def export_tickets(request: Request, user: User = Depends(_permission("read"))):
    return success(service.export_tickets(request.app.state.engine, user),
                   "Support tickets exported successfully")


@tickets.get("/{ticket_id}")
def get_ticket(ticket_id: str, request: Request, user: User = Depends(_permission("read"))):
    return success(service.get_ticket(request.app.state.engine, user, ticket_id),
                   "Support ticket retrieved successfully")


@tickets.post("", status_code=201)
async def create_ticket(request: Request, user: User = Depends(_permission("create"))):
    await run_in_threadpool(service.assert_tenant_access, request.app.state.engine, user, "create")
    fields, files = await _payload(request)
    dto = _validate(fields, TICKET_FIELDS)
    data = await run_in_threadpool(
        service.create_ticket, request, user, user.tenant_id, dto, files)
    return success(data, "Support ticket created successfully")


@tickets.post("/{ticket_id}/messages", status_code=201)
async def create_message(ticket_id: str, request: Request,
                         user: User = Depends(_permission("update"))):
    await run_in_threadpool(
        service.assert_tenant_ticket, request.app.state.engine, user, ticket_id)
    fields, files = await _payload(request)
    dto = _validate(fields, MESSAGE_FIELDS)
    if dto.get("isInternal"):
        raise forbidden("Only admins can create internal notes")
    data = await run_in_threadpool(
        service.add_message, request, user, ticket_id, dto, files, False)
    return success(data, "Support ticket message added successfully")


@tickets.patch("/{ticket_id}")
async def update_ticket(ticket_id: str, request: Request,
                        user: User = Depends(_permission("update"))):
    dto = check(await read_json(request), UPDATE_FIELDS)
    data = await run_in_threadpool(service.update_ticket, request, user, ticket_id, dto)
    return success(data, "Support ticket updated successfully")


@admin.get("")
def admin_list(request: Request, user: User = Depends(_admin("read"))):
    rows, meta, links = service.admin_list(
        request.app.state.engine, user, parse_query(request))
    return paginated(rows, meta, links, "Support tickets retrieved successfully")


@admin.post("", status_code=201)
async def admin_create(request: Request, user: User = Depends(_admin("create"))):
    await run_in_threadpool(service.assert_admin_access, request.app.state.engine, user, "create")
    fields, files = await _payload(request)
    dto = _validate(fields, ADMIN_TICKET_FIELDS)
    data = await run_in_threadpool(service.admin_create, request, user, dto, files)
    return success(data, "Support ticket created successfully")


@admin.get("/{ticket_id}")
def admin_get(ticket_id: str, request: Request, user: User = Depends(_admin("read"))):
    return success(service.admin_get(request.app.state.engine, user, ticket_id),
                   "Support ticket retrieved successfully")


@admin.post("/{ticket_id}/messages", status_code=201)
async def admin_message(ticket_id: str, request: Request,
                        user: User = Depends(_admin("update"))):
    await run_in_threadpool(
        service.assert_admin_ticket, request.app.state.engine, user, ticket_id)
    fields, files = await _payload(request)
    dto = _validate(fields, MESSAGE_FIELDS)
    data = await run_in_threadpool(
        service.add_message, request, user, ticket_id, dto, files, True)
    return success(data, "Support ticket message added successfully")


@admin.patch("/{ticket_id}")
async def admin_update(ticket_id: str, request: Request,
                       user: User = Depends(_admin("update"))):
    dto = check(await read_json(request), UPDATE_FIELDS)
    data = await run_in_threadpool(service.update_ticket, request, user, ticket_id, dto)
    return success(data, "Support ticket updated successfully")


def _patient(limit: int | None = None):
    """A signed-in patient; `limit` is the route's own allowance per 15 minutes."""
    own = Throttle(limit, 900) if limit else None

    def dependency(request: Request) -> User:
        if own is None:
            enforce_throttle(request)
        else:
            route = request.scope["route"].path
            wait = own.hit(f"{request.method} {route} {tracker(request)}")
            if wait is not None:
                amount = max(1, wait) if wait < 60 else math.ceil(wait / 60)
                unit = ("second" if wait < 60 else "minute") + ("" if amount == 1 else "s")
                raise ApiError(
                    429, f"Too many attempts. Please wait {amount} {unit} and try again.",
                    {"Retry-After": str(wait)})
        user = authenticate(request)
        if user.type != "PATIENT":
            raise forbidden("Patient access required")
        if not user.id:
            raise unauthorized("Authenticated patient not found")
        return user

    return dependency


def _ticket_id(value: str) -> str:
    check({"id": value}, {"id": Field(*uuid_value("id"))})
    return value


@portal.get("")
def patient_list(request: Request, user: User = Depends(_patient())):
    rows, meta, links = service.patient_list(
        request.app.state.engine, user.id, parse_query(request))
    return paginated(rows, meta, links, "Support requests retrieved successfully")


@portal.get("/{ticket_id}")
def patient_get(ticket_id: str, request: Request, user: User = Depends(_patient())):
    data = service.patient_get(request.app.state.engine, user.id, _ticket_id(ticket_id))
    return success(data, "Support request retrieved successfully")


@portal.post("", status_code=201)
async def patient_create(request: Request, user: User = Depends(_patient(5))):
    dto = check(_trimmed(await read_json(request)), PATIENT_TICKET_FIELDS)
    data = await run_in_threadpool(service.patient_create, request, user, dto)
    return success(data, "Support request sent")


@portal.post("/{ticket_id}/messages", status_code=201)
async def patient_message(ticket_id: str, request: Request,
                          user: User = Depends(_patient(20))):
    ticket_id = _ticket_id(ticket_id)
    dto = check(_trimmed(await read_json(request)), PATIENT_MESSAGE_FIELDS)
    data = await run_in_threadpool(service.patient_message, request, user, ticket_id, dto)
    return success(data, "Reply sent")


@router.websocket("/ws/support-tickets")
async def support_socket(websocket: WebSocket):
    await realtime.serve(websocket, service.assert_socket_access)


for child in (tickets, admin, portal):
    router.include_router(child)

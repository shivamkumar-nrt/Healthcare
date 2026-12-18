"""Live chat controller: the clinic's panel, the platform's desk, the patient portal's, and the socket."""

from fastapi import APIRouter, Depends, Request, WebSocket
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User, authenticate
from app.core.dto import check
from app.common.filters.errors import forbidden
from app.common.guards.permission_guard import require_permission
from app.common.guards.permissions import assert_any_permission
from app.common.interceptors.response import success
from app.common.guards.throttle import enforce_throttle
from app.common.pipes.validation import read_json
from app.modules.live_chat.service import live_chat_service as service
from app.modules.live_chat.service import live_chat_realtime_service as realtime
from app.modules.live_chat.dto.live_chat_dto import (
    GROUP_FIELDS, GROUP_UPDATE_FIELDS, MESSAGE_FIELDS, PATIENT_FIELDS, STAFF_FIELDS, TYPING_FIELDS,
)

SENT = "Live chat message sent successfully"
STARTED = "Live chat conversation started successfully"
LISTED = "Live chat conversations retrieved successfully"
FOUND = "Live chat conversation retrieved successfully"
READ = "Live chat conversation marked as read"
TYPING = "Live chat typing state retrieved successfully"
TYPED = "Live chat typing state updated successfully"


async def _dto(request: Request, fields: dict) -> dict:
    return check(await read_json(request), fields)


def _engine(request: Request):
    return request.app.state.engine


def _admin(action: str):
    """The admin controller has no TenantMismatchGuard."""
    def dependency(request: Request, _=Depends(enforce_throttle)) -> User:
        user = authenticate(request)
        with _engine(request).connect() as conn:
            assert_any_permission(conn, user, (f"admin:live_chat:{action}",))
        return user

    return dependency


def _patient(request: Request, _=Depends(enforce_throttle)) -> User:
    user = authenticate(request)
    if user.type != "PATIENT":
        raise forbidden("Patient access required")
    return user


_read = require_permission("tenant:live_chat:read")
_update = require_permission("tenant:live_chat:update")

router = APIRouter()
staff = APIRouter(prefix="/api/v1/live-chat", tags=["live-chat"])
admin = APIRouter(prefix="/api/v1/live-chat/admin", tags=["live-chat-admin"])
portal = APIRouter(prefix="/api/v1/patient-portal/live-chat", tags=["patient-portal-live-chat"])


@staff.get("/conversations")
def list_conversations(request: Request, user: User = Depends(_read)):
    return success(service.list_tenant_conversations(_engine(request), user), LISTED)


@staff.get("/staff")
def list_staff(request: Request, user: User = Depends(_read)):
    return success(service.list_tenant_staff(_engine(request), user),
                   "Live chat staff contacts retrieved successfully")


@staff.post("/groups", status_code=201)
async def create_group(request: Request, user: User = Depends(_update)):
    dto = await _dto(request, GROUP_FIELDS)
    data = await run_in_threadpool(service.create_group, _engine(request), user, dto)
    return success(data, "Live chat group created successfully")


@staff.patch("/groups/{conversation_id}")
async def update_group(conversation_id: str, request: Request, user: User = Depends(_update)):
    dto = await _dto(request, GROUP_UPDATE_FIELDS)
    data = await run_in_threadpool(
        service.update_group, _engine(request), user, conversation_id, dto)
    return success(data, "Live chat group updated successfully")


@staff.post("/groups/{conversation_id}/leave", status_code=201)
def leave_group(conversation_id: str, request: Request, user: User = Depends(_update)):
    return success(service.leave_group(_engine(request), user, conversation_id),
                   "You left the group")


def _query(request: Request) -> str:
    values = request.query_params.getlist("q")
    return values[0] if values else ""


@staff.get("/staff/search")
def search_staff(request: Request, user: User = Depends(_read)):
    return success(service.search_staff(_engine(request), user, _query(request)),
                   "Live chat staff targets retrieved successfully")


@staff.get("/patients/search")
def search_patients(request: Request, user: User = Depends(_read)):
    return success(service.search_patients(_engine(request), user, _query(request)),
                   "Live chat patient targets retrieved successfully")


@staff.post("/staff/conversations", status_code=201)
async def start_staff(request: Request, user: User = Depends(_update)):
    dto = await _dto(request, STAFF_FIELDS)
    data = await run_in_threadpool(
        service.start_staff_conversation, _engine(request), user, dto["userId"])
    return success(data, STARTED)


@staff.post("/patients/conversations", status_code=201)
async def start_patient(request: Request, user: User = Depends(_update)):
    dto = await _dto(request, PATIENT_FIELDS)
    data = await run_in_threadpool(
        service.start_patient_conversation, _engine(request), user, dto["patientId"])
    return success(data, STARTED)


def _conversation_routes(api: APIRouter, kind: str, read, update) -> None:
    """The per-conversation routes, the same for all three audiences."""
    def who(user: User) -> tuple:
        if kind == "patient":
            return service.Reader(kind, patient_id=user.id), None
        return service.Reader(kind, user.id), user.tenant_id if kind == "tenant" else None

    @api.get("/conversations/{conversation_id}")
    def get_conversation(conversation_id: str, request: Request, user: User = Depends(read)):
        return success(service.get_conversation(_engine(request), conversation_id, *who(user)),
                       FOUND)

    @api.post("/conversations/{conversation_id}/messages", status_code=201)
    async def send_message(conversation_id: str, request: Request,
                           user: User = Depends(update)):
        dto = await _dto(request, MESSAGE_FIELDS)
        data = await run_in_threadpool(
            service.send_message, _engine(request), conversation_id, dto, *who(user))
        return success(data, SENT)

    @api.patch("/conversations/{conversation_id}/read")
    def mark_read(conversation_id: str, request: Request, user: User = Depends(update)):
        return success(service.mark_read(_engine(request), conversation_id, *who(user)), READ)

    @api.get("/conversations/{conversation_id}/typing")
    def get_typing(conversation_id: str, request: Request, user: User = Depends(read)):
        return success(service.get_typing(_engine(request), conversation_id, *who(user)), TYPING)

    @api.patch("/conversations/{conversation_id}/typing")
    async def set_typing(conversation_id: str, request: Request,
                         user: User = Depends(update)):
        dto = await _dto(request, TYPING_FIELDS)
        data = await run_in_threadpool(
            service.set_typing, _engine(request), conversation_id, dto["isTyping"], *who(user))
        return success(data, TYPED)


@admin.get("/conversations")
def admin_conversations(request: Request, user: User = Depends(_admin("read"))):
    return success(service.list_admin_conversations(_engine(request), user), LISTED)


@portal.get("/conversations")
def patient_conversations(request: Request, user: User = Depends(_patient)):
    return success(service.list_patient_conversations(_engine(request), user.id), LISTED)


@portal.get("/contacts")
def patient_contacts(request: Request, user: User = Depends(_patient)):
    return success(service.list_patient_contacts(_engine(request), user.id),
                   "Live chat contacts retrieved successfully")


@portal.post("/staff/conversations", status_code=201)
async def patient_start_staff(request: Request, user: User = Depends(_patient)):
    dto = await _dto(request, STAFF_FIELDS)
    data = await run_in_threadpool(
        service.start_patient_staff_conversation, _engine(request), user.id, dto["userId"])
    return success(data, STARTED)


_conversation_routes(staff, "tenant", _read, _update)
_conversation_routes(admin, "admin", _admin("read"), _admin("update"))
_conversation_routes(portal, "patient", _patient, _patient)


@router.websocket("/ws/live-chat")
async def live_chat_socket(websocket: WebSocket):
    await realtime.serve(websocket, service.assert_socket_access)


for child in (staff, admin, portal):
    router.include_router(child)

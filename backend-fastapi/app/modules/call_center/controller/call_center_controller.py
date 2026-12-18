"""Call center controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import dto
from app.common.guards.auth import User
from app.common.filters.errors import bad_request
from app.common.guards.permission_guard import require_permission
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.call_center.service import call_center_service as service
from app.modules.call_center.dto.call_center_dto import CALL, NOTES

READ = require_permission("tenant:call_center:read")
CREATE = require_permission("tenant:call_center:create")
UPDATE = require_permission("tenant:call_center:update")
EXPORT = require_permission("tenant:call_center:export")


def _tenant(user: User) -> User:
    if not user.tenant_id:
        raise bad_request("Authenticated user does not belong to a tenant.")
    return user


router = APIRouter(prefix="/api/v1/call-center", tags=["call-center"])


@router.get("/calls")
def list_calls(request: Request, user: User = Depends(READ)):
    rows, meta, links = service.list_calls(
        request.app.state.engine, _tenant(user), parse_query(request))
    return paginated(rows, meta, links, "Call logs retrieved successfully")


@router.get("/dashboard")
def dashboard(request: Request, user: User = Depends(READ)):
    data = service.get_stats(request.app.state.engine, _tenant(user))
    return success(data, "Call center dashboard retrieved successfully")


@router.get("/calls/export")
def export_calls(request: Request, user: User = Depends(EXPORT)):
    data = service.export_calls(request.app.state.engine, _tenant(user))
    return success(data, "Call logs exported successfully")


@router.get("/calls/{call_id}")
def get_call(call_id: str, request: Request, user: User = Depends(READ)):
    data = service.get_call(request.app.state.engine, _tenant(user), call_id)
    return success(data, "Call log retrieved successfully")


@router.post("/calls", status_code=201)
async def create_call(request: Request, user: User = Depends(CREATE)):
    body = dto.check(await read_json(request), CALL)
    data = await run_in_threadpool(
        service.create_call, request.app.state.engine, _tenant(user), body)
    return success(data, "Call log created successfully")


@router.patch("/calls/{call_id}/notes")
async def update_notes(call_id: str, request: Request, user: User = Depends(UPDATE)):
    body = dto.check(await read_json(request), NOTES)
    data = await run_in_threadpool(
        service.update_notes, request.app.state.engine, _tenant(user), call_id, body)
    return success(data, "Call log notes updated successfully")

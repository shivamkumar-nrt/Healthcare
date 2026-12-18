"""Role change requests controller: HTTP routes only."""

import math

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import dto
from app.common.guards.auth import User
from app.common.filters.errors import ApiError, bad_request
from app.common.guards.permission_guard import require_permission
from app.core.nest_rules import params_dto, query_object
from app.common.interceptors.response import success
from app.common.guards.throttle import Throttle, tracker
from app.common.pipes.validation import read_json
from app.modules.role_change_requests.service import role_change_requests_service as service
from app.modules.role_change_requests.dto.role_change_requests_dto import APPROVE, CREATE, QUERY, REJECT, trimmed

SIGNED_IN = require_permission()


def _hourly_limit(request: Request) -> None:
    """@Throttle: ten requests an hour, counted before anything else is checked."""
    state = request.app.state
    if not hasattr(state, "role_request_throttle"):
        state.role_request_throttle = Throttle(limit=10, window=3600)
    wait = state.role_request_throttle.hit(tracker(request))
    if wait is None:
        return
    amount, unit = (max(1, wait), "second") if wait < 60 else (math.ceil(wait / 60), "minute")
    plural = "" if amount == 1 else "s"
    raise ApiError(429, f"Too many attempts. Please wait {amount} {unit}{plural} and try again.",
                   {"Retry-After": str(wait)})


def _tenant(user: User) -> User:
    if not user.tenant_id:
        raise bad_request("Authenticated user does not belong to a tenant.")
    return user


router = APIRouter(prefix="/api/v1/role-change-requests", tags=["role-change-requests"])


@router.get("/mine")
def mine(request: Request, user: User = Depends(SIGNED_IN)):
    data = service.get_mine(request.app.state.engine, _tenant(user))
    return success(data, "Role change request retrieved")


@router.get("/roles")
def roles(request: Request, user: User = Depends(SIGNED_IN)):
    data = service.requestable_roles(request.app.state.engine, _tenant(user))
    return success(data, "Roles retrieved")


@router.post("", status_code=201, dependencies=[Depends(_hourly_limit)])
async def create(request: Request, user: User = Depends(SIGNED_IN)):
    body = dto.check(trimmed(await read_json(request)), CREATE)
    data = await run_in_threadpool(service.create, request.app.state.engine, _tenant(user), body)
    return success(data, "Role change requested")


@router.get("")
def list_for_review(request: Request, user: User = Depends(SIGNED_IN)):
    query = dto.check(query_object(request), QUERY)
    data = service.list_for_review(request.app.state.engine, _tenant(user), query.get("status"))
    return success(data, "Role change requests retrieved")


@router.post("/{request_id}/approve")
async def approve(request_id: str, request: Request, user: User = Depends(SIGNED_IN)):
    body = dto.check(trimmed(await read_json(request)), APPROVE)
    params_dto(id=request_id)
    data = await run_in_threadpool(
        service.approve, request, _tenant(user), request_id, body.get("note"))
    return success(data, "Role change approved")


@router.post("/{request_id}/reject")
async def reject(request_id: str, request: Request, user: User = Depends(SIGNED_IN)):
    body = dto.check(trimmed(await read_json(request)), REJECT)
    params_dto(id=request_id)
    data = await run_in_threadpool(
        service.reject, request.app.state.engine, _tenant(user), request_id, body["note"])
    return success(data, "Role change rejected")

"""Dashboard controller: HTTP routes and the setup-guide event stream."""

import asyncio
import datetime as dt
import json

from fastapi import APIRouter, Depends, Request
from fastapi.responses import StreamingResponse
from starlette.concurrency import run_in_threadpool

from app.core import dto, setup_guide_live
from app.common.guards.auth import User, authenticate
from app.common.filters.errors import ApiError, bad_request
from app.common.guards.permission_guard import require_permission
from app.core.nest_rules import query_object
from app.common.interceptors.response import iso_utc, success
from app.modules.dashboard.service import dashboard_service as service
from app.modules.dashboard.service import dashboard_setup_guide_service as setup_guide
from app.modules.dashboard.dto.dashboard_dto import QUERY

READ = require_permission("tenant:dashboard:read")
# Seconds between looks for a change, and between keep-alive comments.
POLL, HEARTBEAT = 5, 25


def _tenant(user: User) -> User:
    if not user.tenant_id:
        raise bad_request("Authenticated user does not belong to a tenant.")
    return user


router = APIRouter(prefix="/api/v1/dashboard", tags=["dashboard"])


@router.get("/tenant-overview")
def tenant_overview(request: Request, user: User = Depends(READ)):
    query = dto.check(query_object(request), QUERY)
    data = service.overview(request.app.state.engine, _tenant(user), query)
    return success(data, "Tenant dashboard overview retrieved successfully")


@router.get("/setup-guide")
def get_setup_guide(request: Request, user: User = Depends(READ)):
    data = setup_guide.snapshot(request.app.state.engine, _tenant(user).tenant_id)
    return success(data, "Tenant dashboard setup guide retrieved successfully")


def _event(tenant_id: str, data: dict) -> str:
    payload = {"type": "setup-guide.snapshot", "tenantId": tenant_id,
               "timestamp": iso_utc(dt.datetime.now(dt.UTC)), "data": data}
    return ("event: setup-guide.snapshot\n"
            f"data: {json.dumps(payload, separators=(',', ':'), ensure_ascii=False)}\n\n")


async def events(request: Request, tenant_id: str, poll: float = POLL,
                 heartbeat: float = HEARTBEAT):
    """A snapshot now and another whenever it changes, until the client leaves or the
    session ends. NestJS is told of changes by the services that make them; looking
    again needs nothing from those modules."""
    engine = request.app.state.engine
    entry = setup_guide_live.subscribe(tenant_id)
    wake = entry[1]
    try:
        last = await run_in_threadpool(setup_guide.snapshot, engine, tenant_id)
        yield _event(tenant_id, last)
        waited = 0.0
        while True:
            try:
                await asyncio.wait_for(wake.wait(), poll)
            except TimeoutError:
                pass
            wake.clear()
            if await request.is_disconnected():
                return
            try:
                await run_in_threadpool(authenticate, request)  # expired or revoked: stop
            except ApiError:
                return
            current = await run_in_threadpool(setup_guide.snapshot, engine, tenant_id)
            if current != last:
                last = current
                yield _event(tenant_id, last)
            waited += poll
            if waited >= heartbeat:
                waited = 0.0
                yield ": keep-alive\n\n"
    finally:
        setup_guide_live.unsubscribe(tenant_id, entry)


@router.get("/setup-guide/stream")
def stream_setup_guide(request: Request, user: User = Depends(READ)):
    return StreamingResponse(
        events(request, _tenant(user).tenant_id), media_type="text/event-stream",
        headers={"Cache-Control": "no-cache, no-transform", "Connection": "keep-alive",
                 "X-Accel-Buffering": "no"})

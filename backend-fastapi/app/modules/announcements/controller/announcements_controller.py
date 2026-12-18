"""Announcements controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import check
from app.common.guards.permission_guard import require_permission
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.core.tenant_context import with_tenant
from app.common.pipes.validation import read_json
from app.modules.announcements.service import announcements_service as service
from app.modules.announcements.dto.announcements_dto import FIELDS, broadcast_fields


def _permission(action: str):
    return with_tenant(require_permission(
        f"admin:announcement:{action}", f"tenant:announcement:{action}"))


router = APIRouter(prefix="/api/v1/announcements", tags=["announcements"])


@router.post("/platform/broadcast", status_code=201)
async def broadcast(request: Request,
                    user: User = Depends(require_permission("admin:announcement:create"))):
    body = await read_json(request)
    dto = check(body, broadcast_fields(body))
    data = await run_in_threadpool(service.broadcast, request, user, dto)
    return success(data, "Announcement broadcast created successfully")


@router.get("")
def list_announcements(request: Request, user: User = Depends(_permission("read"))):
    rows, meta, links = service.list_announcements(
        request.app.state.engine, user, parse_query(request))
    return paginated(rows, meta, links, "Announcements retrieved successfully")


@router.get("/{announcement_id}")
def get_announcement(announcement_id: str, request: Request,
                     user: User = Depends(_permission("read"))):
    data = service.get_announcement(request.app.state.engine, user, announcement_id)
    return success(data, "Announcement retrieved successfully")


@router.post("", status_code=201)
async def create_announcement(request: Request, user: User = Depends(_permission("create"))):
    dto = check(await read_json(request), FIELDS)
    data = await run_in_threadpool(service.create_announcement, request, user, dto)
    return success(data, "Announcement created successfully")


@router.put("/{announcement_id}")
async def update_announcement(announcement_id: str, request: Request,
                              user: User = Depends(_permission("update"))):
    dto = check(await read_json(request), FIELDS, partial=True)
    data = await run_in_threadpool(
        service.update_announcement, request, user, announcement_id, dto)
    return success(data, "Announcement updated successfully")


@router.delete("/{announcement_id}")
def delete_announcement(announcement_id: str, request: Request,
                        user: User = Depends(_permission("delete"))):
    data = service.delete_announcement(request, user, announcement_id)
    return success(data, "Announcement deleted successfully")

"""Navigation controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import check
from app.common.guards.permission_guard import require_permission
from app.core.query import query_object
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.navigation.service import navigation_service as service
from app.modules.navigation.dto.navigation_dto import DELETE, REPLACE, TOGGLE, UPSERT
from app.modules.navigation.entity.navigation_entity import MANIFEST

SIGNED_IN = require_permission()
READ = require_permission("admin:setting:read", "tenant:navigation:read")
UPDATE = require_permission("admin:setting:update", "tenant:navigation:update")

router = APIRouter(prefix="/api/v1/navigation", tags=["navigation"])


@router.get("/tenant-manifest")
def tenant_manifest(user: User = Depends(SIGNED_IN)):
    return success(MANIFEST, "Navigation manifest retrieved successfully")


@router.get("/bookmarks")
def get_bookmarks(request: Request, user: User = Depends(READ)):
    bookmarks = service.get_bookmarks(request.app.state.engine, user.id)
    return success({"bookmarks": bookmarks}, "Navigation bookmarks retrieved successfully")


@router.put("/bookmarks")
async def replace_bookmarks(request: Request, user: User = Depends(UPDATE)):
    dto = check(await read_json(request), REPLACE)
    bookmarks = await run_in_threadpool(
        service.replace_bookmarks, request.app.state.engine, user.id, dto["bookmarks"])
    return success({"bookmarks": bookmarks}, "Navigation bookmarks updated successfully")


@router.post("/bookmarks/toggle", status_code=201)
async def toggle_bookmark(request: Request, user: User = Depends(UPDATE)):
    dto = check(await read_json(request), TOGGLE)
    data = await run_in_threadpool(
        service.toggle_bookmark, request.app.state.engine, user.id, dto["routeId"])
    return success(data, "Navigation bookmark toggled successfully")


@router.get("/recent-searches")
def get_recent_searches(request: Request, user: User = Depends(READ)):
    recent = service.get_recent_searches(request.app.state.engine, user.id)
    return success({"recentSearches": recent},
                   "Navigation recent searches retrieved successfully")


@router.post("/recent-searches", status_code=201)
async def add_recent_search(request: Request, user: User = Depends(UPDATE)):
    dto = check(await read_json(request), UPSERT)
    recent = await run_in_threadpool(
        service.add_recent_search, request.app.state.engine, user.id, dto["term"])
    return success({"recentSearches": recent},
                   "Navigation recent search updated successfully")


@router.delete("/recent-searches")
def delete_recent_search(request: Request, user: User = Depends(UPDATE)):
    dto = check(query_object(request), DELETE)
    data = service.delete_recent_search(request.app.state.engine, user.id, dto.get("term"))
    return success(data, "Navigation recent searches updated successfully")

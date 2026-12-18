"""settings/appearance routes: the clinic's look, plus each user's font scale."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core.dto import check
from app.common.guards.auth import User
from app.common.interceptors.response import success
from app.common.guards.tenancy import resolve_subdomain
from app.common.guards.throttle import enforce_throttle
from app.common.pipes.validation import read_json
from app.modules.settings.controller import base
from app.modules.settings.dto.appearance import FIELDS, PREFERENCE_FIELDS, whole
from app.modules.settings.service import appearance as service

router = APIRouter()
READ = base.permission("tenant:settings.general:read", "tenant:settings.general:update")
UPDATE = base.permission("tenant:settings.general:update")
SIGNED_IN = base.permission()


@router.get("/appearance/public", dependencies=[Depends(enforce_throttle)])
def public_appearance(request: Request):
    slug = resolve_subdomain(request, request.app.state.settings.root_domains) or "admin"
    data = service.public_settings(request.app.state.engine, slug)
    return success(data, "Public appearance settings retrieved")


@router.get("/appearance")
def get_appearance(request: Request, user: User = Depends(READ)):
    data = service.current_settings(request.app.state.engine, user.tenant_id)
    return success(data, "Appearance settings retrieved")


@router.patch("/appearance")
async def patch_appearance(request: Request, user: User = Depends(UPDATE)):
    dto = check(whole(await read_json(request)), FIELDS)
    data = await run_in_threadpool(service.update, request.app.state.engine, user.tenant_id, dto)
    return success(data, "Appearance settings updated")


@router.get("/appearance/me")
def my_appearance(request: Request, user: User = Depends(SIGNED_IN)):
    data = service.get_preference(request.app.state.engine, user)
    return success(data, "Display preference retrieved")


@router.patch("/appearance/me")
async def patch_my_appearance(request: Request, user: User = Depends(SIGNED_IN)):
    dto = check(whole(await read_json(request)), PREFERENCE_FIELDS)
    data = await run_in_threadpool(
        service.update_preference, request.app.state.engine, user, dto["fontScale"])
    return success(data, "Display preference updated")

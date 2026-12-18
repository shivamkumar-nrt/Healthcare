"""settings/general and settings/branding routes."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core.dto import check
from app.common.guards.auth import User
from app.common.interceptors.response import success
from app.common.guards.tenancy import resolve_subdomain
from app.common.guards.throttle import enforce_throttle
from app.common.pipes.validation import read_json
from app.modules.settings.controller import base
from app.modules.settings.dto.general import GENERAL_FIELDS, branding_fields
from app.modules.settings.service import general as service


def _slug(request: Request) -> str:
    return resolve_subdomain(request, request.app.state.settings.root_domains) or "admin"


router = APIRouter()

READ_GENERAL = base.permission("admin:setting:read", "tenant:settings.general:read")
UPDATE_GENERAL = base.permission("admin:setting:update", "tenant:settings.general:update")
READ_BRANDING = base.permission("admin:setting:read", "tenant:settings.branding:read")
UPDATE_BRANDING = base.permission("admin:setting:update", "tenant:settings.branding:update")


@router.get("/general")
def get_general(request: Request, user: User = Depends(READ_GENERAL)):
    data = service.current_general(request.app.state.engine, user)
    return success(data, "General settings retrieved")


@router.get("/general/public", dependencies=[Depends(enforce_throttle)])
def public_general(request: Request):
    data = service.public_general(request.app.state.engine, _slug(request))
    return success(data, "Public general settings retrieved")


@router.patch("/general")
async def patch_general(request: Request, user: User = Depends(UPDATE_GENERAL)):
    dto = check(await read_json(request), GENERAL_FIELDS)
    data = await run_in_threadpool(service.update_general, request, user, dto)
    return success(data, "General settings updated")


@router.get("/branding")
def get_branding(request: Request, user: User = Depends(READ_BRANDING)):
    data = service.current_branding(request.app.state.engine, user)
    return success(data, "Branding settings retrieved")


@router.get("/branding/public", dependencies=[Depends(enforce_throttle)])
def public_branding(request: Request):
    data = service.public_branding(request.app.state.engine, _slug(request))
    return success(data, "Public branding settings retrieved")


@router.patch("/branding")
async def patch_branding(request: Request, user: User = Depends(UPDATE_BRANDING)):
    body = await read_json(request)
    dto = check(body, branding_fields(body))
    data = await run_in_threadpool(service.update_branding, request, user, dto)
    return success(data, "Branding settings updated")

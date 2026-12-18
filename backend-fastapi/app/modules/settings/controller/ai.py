"""settings/ai-providers (platform admins) and settings/ai-reporting (each clinic) routes."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core.dto import check
from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.settings.controller import base
from app.modules.settings.dto.ai import PROVIDER_FIELDS, REPORTING_FIELDS
from app.modules.settings.service import ai as service

router = APIRouter()
# The service alone asks for a platform admin; the guard is the permission.
READ_PROVIDERS = require_permission("admin:setting:read")
UPDATE_PROVIDERS = require_permission("admin:setting:update")
READ_REPORTING = base.permission("tenant:settings.ai-reporting:read",
                                 "tenant:settings.ai-reporting:update")
UPDATE_REPORTING = base.permission("tenant:settings.ai-reporting:update")


@router.get("/ai-providers")
def get_providers(request: Request, user: User = Depends(READ_PROVIDERS)):
    data = service.get_providers(request.app.state.engine, user)
    return success(data, "AI provider settings retrieved")


@router.patch("/ai-providers")
async def patch_providers(request: Request, user: User = Depends(UPDATE_PROVIDERS)):
    dto = check(await read_json(request), PROVIDER_FIELDS)
    data = await run_in_threadpool(service.update_providers, request.app.state.engine, user, dto)
    return success(data, "AI provider settings updated")


@router.get("/ai-reporting")
def get_reporting(request: Request, user: User = Depends(READ_REPORTING)):
    data = service.get_reporting(request.app.state.engine, user.tenant_id)
    return success(data, "AI reporting settings retrieved")


@router.patch("/ai-reporting")
async def patch_reporting(request: Request, user: User = Depends(UPDATE_REPORTING)):
    dto = check(await read_json(request), REPORTING_FIELDS)
    data = await run_in_threadpool(service.update_reporting, request.app.state.engine,
                                   user.tenant_id, dto)
    return success(data, "AI reporting settings updated")

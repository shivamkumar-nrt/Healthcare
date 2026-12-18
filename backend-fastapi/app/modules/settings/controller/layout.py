"""settings/consultation-layout routes."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core.dto import check
from app.common.guards.auth import User
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.settings.controller import base
from app.modules.settings.dto.layout import FIELDS
from app.modules.settings.service import layout as service

router = APIRouter()
READ = base.permission("tenant:settings.general:read", "tenant:settings.general:update",
                       "tenant:opd.consultation:emr", "tenant:opd.consultation:view")
UPDATE = base.permission("tenant:settings.general:update")


@router.get("/consultation-layout")
def get_layout(request: Request, user: User = Depends(READ)):
    data = service.get_settings(request.app.state.engine, user.tenant_id)
    return success(data, "Consultation layout settings retrieved")


@router.patch("/consultation-layout")
async def patch_layout(request: Request, user: User = Depends(UPDATE)):
    dto = check(await read_json(request), FIELDS)
    data = await run_in_threadpool(service.update, request.app.state.engine, user.tenant_id, dto)
    return success(data, "Consultation layout settings updated")

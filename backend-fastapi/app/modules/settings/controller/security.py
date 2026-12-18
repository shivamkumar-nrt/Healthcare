"""settings/security routes."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core.dto import check
from app.common.guards.auth import User
from app.core.jsnum import to_number
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.settings.controller import base
from app.modules.settings.dto.security import FIELDS
from app.modules.settings.entity.security import NUMBERS
from app.modules.settings.service import security as service

router = APIRouter()
READ = base.permission("admin:setting:read", "tenant:settings.security:read")
UPDATE = base.permission("admin:setting:update", "tenant:settings.security:update")


@router.get("/security")
def get_security(request: Request, user: User = Depends(READ)):
    data = service.get_settings(request, user)
    return success(data, "Security settings retrieved")


@router.patch("/security")
async def patch_security(request: Request, user: User = Depends(UPDATE)):
    body = await read_json(request)
    if isinstance(body, dict):
        body = {k: to_number(v) if k in NUMBERS else v for k, v in body.items()}
    dto = check(body, FIELDS)
    data = await run_in_threadpool(service.update, request, user, dto)
    return success(data, "Security settings updated")

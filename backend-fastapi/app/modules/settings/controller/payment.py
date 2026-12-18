"""settings/payment-gateway routes."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core.dto import check
from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.settings.dto.payment import FIELDS
from app.modules.settings.service import payment as service

router = APIRouter()
READ = require_permission("admin:setting:read", "tenant:settings.payment-gateway:read")
UPDATE = require_permission("admin:setting:update", "tenant:settings.payment-gateway:update")


@router.get("/payment-gateway")
def get_gateway(request: Request, user: User = Depends(READ)):
    data = service.get_gateway(request.app.state.engine, user)
    return success(data, "Payment gateway settings retrieved")


@router.patch("/payment-gateway")
async def patch_gateway(request: Request, user: User = Depends(UPDATE)):
    dto = check(await read_json(request), FIELDS)
    data = await run_in_threadpool(service.update, request.app.state.engine, user, dto)
    return success(data, "Payment gateway settings updated")

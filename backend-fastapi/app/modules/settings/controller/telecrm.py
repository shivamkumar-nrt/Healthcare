"""settings/telecrm routes: the lead-push integration."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core.dto import check
from app.common.guards.auth import User
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.settings.controller import base
from app.modules.settings.dto.telecrm import fields
from app.modules.settings.service import telecrm as service

router = APIRouter()
READ = base.permission("admin:setting:read", "tenant:settings.integrations:read")
UPDATE = base.permission("admin:setting:update", "tenant:settings.integrations:update")


@router.get("/telecrm")
def get_telecrm(request: Request, user: User = Depends(READ)):
    data = service.get_telecrm(request.app.state.engine, user)
    return success(data, "TeleCRM settings retrieved")


@router.patch("/telecrm")
async def patch_telecrm(request: Request, user: User = Depends(UPDATE)):
    body = await read_json(request)
    dto = check(body, fields(body))
    data = await run_in_threadpool(service.update, request.app.state.engine, user, dto)
    return success(data, "TeleCRM settings updated")


@router.post("/telecrm/test-connection", status_code=201)
def post_telecrm_test(request: Request, user: User = Depends(UPDATE)):
    data = service.test_connection(request.app.state.engine, user)
    return success(data, "TeleCRM connection tested")

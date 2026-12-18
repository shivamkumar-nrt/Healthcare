"""settings/calling routes: Zoom / Google Meet credentials."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core.dto import check
from app.common.guards.auth import User
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.settings.controller import base
from app.modules.settings.dto.calling import FIELDS
from app.modules.settings.service import calling as service

router = APIRouter()
READ = base.permission("admin:setting:read", "tenant:settings.integrations:read")
UPDATE = base.permission("admin:setting:update", "tenant:settings.integrations:update")


@router.get("/calling")
def get_calling(request: Request, user: User = Depends(READ)):
    data = service.get_calling(request.app.state.engine, user)
    return success(data, "Calling settings retrieved")


@router.patch("/calling")
async def patch_calling(request: Request, user: User = Depends(UPDATE)):
    dto = check(await read_json(request), FIELDS)
    data = await run_in_threadpool(service.update, request.app.state.engine, user, dto)
    return success(data, "Calling settings updated")


@router.post("/calling/test-connection", status_code=201)
def post_calling_test(request: Request, user: User = Depends(READ)):
    data = service.test_connection(request.app.state.engine, user)
    return success(data, "Calling connection tested")

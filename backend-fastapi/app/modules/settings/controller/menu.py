"""settings/menu-visibility routes."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core.dto import check
from app.common.guards.auth import User
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.settings.controller import base
from app.modules.settings.dto.menu import FIELDS, PARAMS
from app.modules.settings.service import menu as service

router = APIRouter()
READ = base.permission("tenant:settings.menu-visibility:read")
UPDATE = base.permission("tenant:settings.menu-visibility:update")
SIGNED_IN = base.permission()


@router.get("/menu-visibility")
def get_menu_visibility(request: Request, user: User = Depends(READ)):
    data = service.current_settings(request.app.state.engine, user.tenant_id)
    return success(data, "Menu visibility settings retrieved")


@router.get("/menu-visibility/roles")
def get_menu_roles(request: Request, user: User = Depends(READ)):
    data = service.list_roles(request.app.state.engine, user.tenant_id)
    return success(data, "Menu visibility roles retrieved")


@router.get("/menu-visibility/me")
def get_my_menu(request: Request, user: User = Depends(SIGNED_IN)):
    data = service.my_hidden_items(request.app.state.engine, user)
    return success(data, "Menu visibility retrieved")


@router.put("/menu-visibility/roles/{role_id}")
async def put_menu_role(role_id: str, request: Request, user: User = Depends(UPDATE)):
    dto = check(await read_json(request), FIELDS)
    check({"roleId": role_id}, PARAMS)
    data = await run_in_threadpool(service.update_role, request, user, role_id, dto["hiddenItems"])
    return success(data, "Menu visibility settings updated")

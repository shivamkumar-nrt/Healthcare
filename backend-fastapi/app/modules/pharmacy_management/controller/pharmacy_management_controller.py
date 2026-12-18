"""Pharmacy management controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.pharmacy_management.service import pharmacy_management_service as service
from app.modules.pharmacy_management.dto.pharmacy_management_dto import check_setting
from app.modules.pharmacy_operators.controller.pharmacy_operators_controller import MANAGE, tenant

router = APIRouter(prefix="/api/v1/pharmacy-management", tags=["pharmacy-management"])


@router.get("")
def get_setting(request: Request, user: User = Depends(MANAGE)):
    data = service.get_management(request, tenant(user))
    return success(data, "Pharmacy setting retrieved successfully")


@router.put("")
async def update_setting(request: Request, user: User = Depends(MANAGE)):
    body = check_setting(await read_json(request))
    data = await run_in_threadpool(service.update_management, request, tenant(user), body)
    return success(data, "Pharmacy setting saved")

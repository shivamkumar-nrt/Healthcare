"""App controller: the two public routes of the API root. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request

from app.common.guards.throttle import enforce_throttle
from app.common.interceptors.response import success
from app.modules.app.service import app_service as service

router = APIRouter(prefix="/api/v1", tags=["app"], dependencies=[Depends(enforce_throttle)])


@router.get("")
def hello(request: Request):
    return success(service.hello(request), "Application info retrieved successfully")


@router.get("/tenant-info")
def tenant_info(request: Request):
    return success(service.tenant_info(request), "Tenant info retrieved successfully")

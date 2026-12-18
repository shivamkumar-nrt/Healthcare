"""TenantPharmacyController: the `ledger-seals` routes. Routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core.pharmacy_common import body_of
from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import success
from app.modules.pharmacy_core_ledger.service import pharmacy_core_ledger_service as service

LIST = require_permission("tenant:pharmacy.accounting:read", "tenant:pharmacy.inventory:stock")
ACCOUNTS = require_permission("tenant:pharmacy.accounting:read")

router = APIRouter(prefix="/api/v1/pharmacy", tags=["tenant-pharmacy"])


@router.get("/ledger-seals")
def list_seals(request: Request, user: User = Depends(LIST)):
    data = service.list_for(request.app.state.engine, request, user)
    return success(data, "Ledger seals retrieved successfully")


@router.post("/ledger-seals", status_code=201)
async def seal(request: Request, user: User = Depends(ACCOUNTS)):
    body = await body_of(request)
    data = await run_in_threadpool(service.seal_period, request.app.state.engine, user, body)
    return success(data, "Period sealed successfully")


@router.get("/ledger-seals/verify")
def verify(request: Request, user: User = Depends(ACCOUNTS)):
    data = service.verify_for(request.app.state.engine, request, user)
    return success(data, "Ledger verification completed")

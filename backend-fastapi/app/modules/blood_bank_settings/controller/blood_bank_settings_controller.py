"""Blood bank settings controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.blood_bank import http
from app.core.blood_bank.core import context
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.blood_bank_settings.service import blood_bank_settings_service as service
from app.modules.blood_bank_settings.dto.blood_bank_settings_dto import CHANGES, FIELDS

READ = http.guard("tenant:blood_bank.settings:read")
EDIT = http.guard("tenant:blood_bank.settings:update")

router = APIRouter(prefix="/api/v1/blood-bank/settings",
                   tags=["tenant-blood-bank-configuration"])


@router.get("")
def get_settings(request: Request, user: User = Depends(READ)):
    return success(service.get(request.app.state.engine, user.tenant_id),
                   "Blood Bank settings retrieved successfully")


@router.put("")
async def update_settings(request: Request, user: User = Depends(EDIT)):
    dto = http.check(await read_json(request), FIELDS, CHANGES)
    data = await run_in_threadpool(service.update, request.app.state.engine,
                                   context(request, user), dto)
    return success(data, "Blood Bank settings updated successfully")

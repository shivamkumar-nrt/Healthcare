"""Blood bank facilities controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.blood_bank import http
from app.core.blood_bank.core import context
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.blood_bank_banks.service import blood_bank_banks_service as service
from app.modules.blood_bank_banks.dto.blood_bank_banks_dto import CHANGES, FIELDS, STATUS

READ = http.guard("tenant:blood_bank.facility:read")
CREATE = http.guard("tenant:blood_bank.facility:create")
UPDATE = http.guard("tenant:blood_bank.facility:update")
DELETE = http.guard("tenant:blood_bank.facility:delete")

router = APIRouter(prefix="/api/v1/blood-bank/banks", tags=["tenant-blood-bank-facilities"])


@router.get("")
def list_banks(request: Request, user: User = Depends(READ)):
    return paginated(*service.list_banks(request, user.tenant_id),
                     "Blood banks retrieved successfully")


@router.get("/{bank_id}")
def get_bank(bank_id: str, request: Request, user: User = Depends(READ)):
    data = service.get(request.app.state.engine, user.tenant_id, http.id_param(bank_id))
    return success(data, "Blood bank retrieved successfully")


@router.post("", status_code=201)
async def create_bank(request: Request, user: User = Depends(CREATE)):
    dto = http.check(await read_json(request), FIELDS, CHANGES)
    data = await run_in_threadpool(service.create, request.app.state.engine,
                                   context(request, user), dto)
    return success(data, "Blood bank created successfully")


@router.patch("/{bank_id}")
async def update_bank(bank_id: str, request: Request, user: User = Depends(UPDATE)):
    http.id_param(bank_id)
    dto = http.check(await read_json(request), FIELDS, CHANGES, partial=True)
    data = await run_in_threadpool(service.update, request.app.state.engine,
                                   context(request, user), bank_id, dto)
    return success(data, "Blood bank updated successfully")


@router.patch("/{bank_id}/status")
async def set_bank_status(bank_id: str, request: Request, user: User = Depends(UPDATE)):
    http.id_param(bank_id)
    dto = http.check(await read_json(request), STATUS)
    data = await run_in_threadpool(service.set_status, request.app.state.engine,
                                   context(request, user), bank_id, dto["status"])
    return success(data, "Blood bank status updated successfully")


@router.delete("/{bank_id}")
def delete_bank(bank_id: str, request: Request, user: User = Depends(DELETE)):
    service.remove(request.app.state.engine, context(request, user), http.id_param(bank_id))
    return success(None, "Blood bank deleted successfully")

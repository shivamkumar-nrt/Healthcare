"""Blood-bank masters controller. Routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.blood_bank import http
from app.core.blood_bank.core import context
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.blood_bank_masters.service import blood_bank_masters_service as service
from app.modules.blood_bank_masters.dto.blood_bank_masters_dto import CHANGES, EDITABLE, FIELDS

READ = http.guard("tenant:blood_bank.settings:read")
EDIT = http.guard("tenant:blood_bank.settings:update")

router = APIRouter(prefix="/api/v1/blood-bank/masters",
                   tags=["tenant-blood-bank-configuration"])


@router.get("")
def list_masters(request: Request, user: User = Depends(READ)):
    return paginated(*service.list_masters(request, user.tenant_id),
                     "Masters retrieved successfully")


@router.get("/{master_id}")
def get_master(master_id: str, request: Request, user: User = Depends(READ)):
    data = service.get(request.app.state.engine, user.tenant_id, http.id_param(master_id))
    return success(data, "Master retrieved successfully")


@router.post("", status_code=201)
async def create_master(request: Request, user: User = Depends(EDIT)):
    dto = http.check(await read_json(request), FIELDS, CHANGES)
    data = await run_in_threadpool(service.create, request.app.state.engine,
                                   context(request, user), dto)
    return success(data, "Master created successfully")


@router.patch("/{master_id}")
async def update_master(master_id: str, request: Request, user: User = Depends(EDIT)):
    http.id_param(master_id)
    dto = http.check(await read_json(request), EDITABLE, CHANGES, partial=True)
    data = await run_in_threadpool(service.update, request.app.state.engine,
                                   context(request, user), master_id, dto)
    return success(data, "Master updated successfully")


@router.delete("/{master_id}")
def delete_master(master_id: str, request: Request, user: User = Depends(EDIT)):
    service.remove(request.app.state.engine, context(request, user), http.id_param(master_id))
    return success(None, "Master deleted successfully")

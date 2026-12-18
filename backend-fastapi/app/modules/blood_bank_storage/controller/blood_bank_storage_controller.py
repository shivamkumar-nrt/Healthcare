from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.blood_bank import http
from app.core.blood_bank.core import context
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.blood_bank_storage.service import blood_bank_storage_service as service
from app.modules.blood_bank_storage.dto.blood_bank_storage_dto import EDITABLE, FIELDS, CHANGES, STATUS

READ = http.guard("tenant:blood_bank.storage:read")
CREATE = http.guard("tenant:blood_bank.storage:create")
UPDATE = http.guard("tenant:blood_bank.storage:update")

router = APIRouter(prefix="/api/v1/blood-bank/storage-locations",
                   tags=["tenant-blood-bank-facilities"])


@router.get("")
def list_locations(request: Request, user: User = Depends(READ)):
    return paginated(*service.list_locations(request, user.tenant_id),
                     "Storage locations retrieved successfully")


@router.get("/{location_id}")
def get_location(location_id: str, request: Request, user: User = Depends(READ)):
    data = service.get(request.app.state.engine, user.tenant_id, http.id_param(location_id))
    return success(data, "Storage location retrieved successfully")


@router.post("", status_code=201)
async def create_location(request: Request, user: User = Depends(CREATE)):
    dto = http.check(await read_json(request), FIELDS, CHANGES)
    data = await run_in_threadpool(service.create, request.app.state.engine,
                                   context(request, user), dto)
    return success(data, "Storage location created successfully")


@router.patch("/{location_id}")
async def update_location(location_id: str, request: Request, user: User = Depends(UPDATE)):
    http.id_param(location_id)
    dto = http.check(await read_json(request), EDITABLE, CHANGES, partial=True)
    data = await run_in_threadpool(service.update, request.app.state.engine,
                                   context(request, user), location_id, dto)
    return success(data, "Storage location updated successfully")


@router.patch("/{location_id}/status")
async def set_location_status(location_id: str, request: Request, user: User = Depends(UPDATE)):
    http.id_param(location_id)
    dto = http.check(await read_json(request), STATUS)
    data = await run_in_threadpool(service.set_status, request.app.state.engine,
                                   context(request, user), location_id, dto["status"])
    return success(data, "Storage location status updated successfully")

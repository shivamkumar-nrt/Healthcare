"""Blood bank transfusions controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.blood_bank import http
from app.core.blood_bank.core import context
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.blood_bank_transfusions.service import blood_bank_transfusions_service as service
from app.modules.blood_bank_transfusions.dto.blood_bank_transfusions_dto import (
    CHANGES, FIELDS, MONITORING, QUERY_CHANGES, QUERY_FIELDS, STOP, STOP_CHANGES)

READ = http.guard("tenant:blood_bank.transfusion:read")
CREATE = http.guard("tenant:blood_bank.transfusion:create")
UPDATE = http.guard("tenant:blood_bank.transfusion:update")

router = APIRouter(prefix="/api/v1/blood-bank/transfusions",
                   tags=["tenant-blood-bank-transfusions"])


@router.get("")
def list_transfusions(request: Request, user: User = Depends(READ)):
    query = http.check_query(request, QUERY_FIELDS, QUERY_CHANGES)
    return paginated(*service.list_transfusions(request, user.tenant_id, query),
                     "Transfusions retrieved successfully")


@router.get("/{transfusion_id}")
def get_transfusion(transfusion_id: str, request: Request, user: User = Depends(READ)):
    data = service.get(request.app.state.engine, user.tenant_id, http.id_param(transfusion_id))
    return success(data, "Transfusion retrieved successfully")


@router.post("", status_code=201)
async def start_transfusion(request: Request, user: User = Depends(CREATE)):
    dto = http.check(await read_json(request), FIELDS, CHANGES)
    data = await run_in_threadpool(service.create, request.app.state.engine,
                                   context(request, user), dto)
    return success(data, "Transfusion started successfully", 201)


@router.post("/{transfusion_id}/monitoring")
async def add_monitoring(transfusion_id: str, request: Request, user: User = Depends(UPDATE)):
    http.id_param(transfusion_id)
    dto = http.check(await read_json(request), MONITORING)
    data = await run_in_threadpool(service.add_monitoring, request.app.state.engine,
                                   context(request, user), transfusion_id, dto)
    return success(data, "Monitoring recorded successfully")


@router.post("/{transfusion_id}/complete")
def complete_transfusion(transfusion_id: str, request: Request, user: User = Depends(UPDATE)):
    data = service.complete(request.app.state.engine, context(request, user),
                            http.id_param(transfusion_id))
    return success(data, "Transfusion completed successfully")


@router.post("/{transfusion_id}/stop")
async def stop_transfusion(transfusion_id: str, request: Request, user: User = Depends(UPDATE)):
    http.id_param(transfusion_id)
    dto = http.check(await read_json(request), STOP, STOP_CHANGES)
    data = await run_in_threadpool(service.stop, request.app.state.engine,
                                   context(request, user), transfusion_id, dto["reason"])
    return success(data, "Transfusion stopped successfully")

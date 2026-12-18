from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.blood_bank import http
from app.core.blood_bank.core import context
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.blood_bank_wastage.service import blood_bank_wastage_service as service
from app.modules.blood_bank_wastage.dto.blood_bank_wastage_dto import CHANGES, FIELDS, QUERY_CHANGES, QUERY_FIELDS, REJECT

READ = http.guard("tenant:blood_bank.wastage:read")
CREATE = http.guard("tenant:blood_bank.wastage:create")
APPROVE = http.guard("tenant:blood_bank.wastage:approve")

router = APIRouter(prefix="/api/v1/blood-bank/wastage", tags=["tenant-blood-bank-wastage"])


@router.get("")
def list_wastage(request: Request, user: User = Depends(READ)):
    query = http.check_query(request, QUERY_FIELDS, QUERY_CHANGES)
    return paginated(*service.list_wastage(request, user.tenant_id, query),
                     "Wastage records retrieved successfully")


@router.get("/{wastage_id}")
def get_wastage(wastage_id: str, request: Request, user: User = Depends(READ)):
    data = service.get(request.app.state.engine, user.tenant_id, http.id_param(wastage_id))
    return success(data, "Wastage record retrieved successfully")


@router.post("", status_code=201)
async def record_wastage(request: Request, user: User = Depends(CREATE)):
    dto = http.check(await read_json(request), FIELDS, CHANGES)
    data = await run_in_threadpool(service.create, request.app.state.engine,
                                   context(request, user), dto)
    return success(data, "Wastage recorded successfully")


@router.post("/{wastage_id}/approve", status_code=201)
def approve_wastage(wastage_id: str, request: Request, user: User = Depends(APPROVE)):
    data = service.decide(request.app.state.engine, context(request, user),
                          http.id_param(wastage_id), "APPROVED")
    return success(data, "Wastage approved successfully")


@router.post("/{wastage_id}/reject", status_code=201)
async def reject_wastage(wastage_id: str, request: Request, user: User = Depends(APPROVE)):
    http.id_param(wastage_id)
    dto = http.check(await read_json(request), REJECT, {"reason": http.trim})
    data = await run_in_threadpool(service.decide, request.app.state.engine,
                                   context(request, user), wastage_id, "REJECTED",
                                   dto["reason"])
    return success(data, "Wastage rejected successfully")

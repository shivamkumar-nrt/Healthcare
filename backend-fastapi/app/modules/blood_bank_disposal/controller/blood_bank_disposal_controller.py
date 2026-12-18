"""Blood bank disposal controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.blood_bank import http
from app.core.blood_bank.core import context
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.blood_bank_disposal.service import blood_bank_disposal_service as service
from app.modules.blood_bank_disposal.dto.blood_bank_disposal_dto import (CHANGES, DECISION, FIELDS, QUERY_CHANGES,
                                                 QUERY_FIELDS, REJECT)

READ = http.guard("tenant:blood_bank.disposal:read")
CREATE = http.guard("tenant:blood_bank.disposal:create")
REVIEW = http.guard("tenant:blood_bank.disposal:review")
APPROVE = http.guard("tenant:blood_bank.disposal:approve")
EXECUTE = http.guard("tenant:blood_bank.disposal:execute")
CANCEL = http.guard("tenant:blood_bank.disposal:create", "tenant:blood_bank.disposal:approve")

router = APIRouter(prefix="/api/v1/blood-bank/disposals", tags=["tenant-blood-bank-disposals"])


@router.get("")
def list_disposals(request: Request, user: User = Depends(READ)):
    query = http.check_query(request, QUERY_FIELDS, QUERY_CHANGES)
    return paginated(*service.list_disposals(request, user.tenant_id, query),
                     "Disposals retrieved successfully")


@router.get("/{disposal_id}")
def get_disposal(disposal_id: str, request: Request, user: User = Depends(READ)):
    data = service.get(request.app.state.engine, user.tenant_id, http.id_param(disposal_id))
    return success(data, "Disposal retrieved successfully")


@router.post("", status_code=201)
async def create_disposal(request: Request, user: User = Depends(CREATE)):
    dto = http.check(await read_json(request), FIELDS, CHANGES)
    data = await run_in_threadpool(service.create, request.app.state.engine,
                                   context(request, user), dto)
    return success(data, "Disposal requested successfully")


@router.post("/{disposal_id}/review", status_code=201)
def review_disposal(disposal_id: str, request: Request, user: User = Depends(REVIEW)):
    data = service.review(request.app.state.engine, context(request, user),
                          http.id_param(disposal_id))
    return success(data, "Disposal moved to review")


@router.post("/{disposal_id}/approve", status_code=201)
async def approve_disposal(disposal_id: str, request: Request, user: User = Depends(APPROVE)):
    http.id_param(disposal_id)
    dto = http.check(await read_json(request), DECISION, {"remarks": http.trim})
    data = await run_in_threadpool(service.approve, request.app.state.engine,
                                   context(request, user), disposal_id, dto)
    return success(data, "Disposal approved successfully")


@router.post("/{disposal_id}/reject", status_code=201)
async def reject_disposal(disposal_id: str, request: Request, user: User = Depends(APPROVE)):
    http.id_param(disposal_id)
    dto = http.check(await read_json(request), REJECT, {"reason": http.trim})
    data = await run_in_threadpool(service.reject, request.app.state.engine,
                                   context(request, user), disposal_id, dto["reason"])
    return success(data, "Disposal rejected successfully")


@router.post("/{disposal_id}/execute", status_code=201)
def execute_disposal(disposal_id: str, request: Request, user: User = Depends(EXECUTE)):
    data = service.execute_disposal(request.app.state.engine, context(request, user),
                           http.id_param(disposal_id))
    return success(data, "Disposal executed successfully")


@router.post("/{disposal_id}/cancel", status_code=201)
def cancel_disposal(disposal_id: str, request: Request, user: User = Depends(CANCEL)):
    data = service.cancel(request.app.state.engine, context(request, user),
                          http.id_param(disposal_id))
    return success(data, "Disposal cancelled successfully")

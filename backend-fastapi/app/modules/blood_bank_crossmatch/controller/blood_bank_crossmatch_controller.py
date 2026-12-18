"""Blood bank cross match controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.blood_bank import http
from app.core.blood_bank.core import context
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.blood_bank_crossmatch.service import blood_bank_crossmatch_service as service
from app.modules.blood_bank_crossmatch.dto.blood_bank_crossmatch_dto import CANCEL, FIELDS, LIST, PAGE_CHANGES, RESULT

READ = http.guard("tenant:blood_bank.crossmatch:read")
CREATE = http.guard("tenant:blood_bank.crossmatch:create")
RESULTS = http.guard("tenant:blood_bank.crossmatch:results")

router = APIRouter(prefix="/api/v1/blood-bank/cross-match",
                   tags=["tenant-blood-bank-cross-match"])


@router.get("")
def list_cross_matches(request: Request, user: User = Depends(READ)):
    query = http.check_query(request, LIST, PAGE_CHANGES)
    return paginated(*service.list_cross_matches(request, user.tenant_id, query),
                     "Cross matches retrieved successfully")


@router.get("/{match_id}")
def get_cross_match(match_id: str, request: Request, user: User = Depends(READ)):
    data = service.get(request.app.state.engine, user.tenant_id, http.id_param(match_id))
    return success(data, "Cross match retrieved successfully")


@router.post("", status_code=201)
async def create_cross_match(request: Request, user: User = Depends(CREATE)):
    dto = http.check(await read_json(request), FIELDS, {"sampleReference": http.trim})
    data = await run_in_threadpool(service.create, request.app.state.engine,
                                   context(request, user), dto)
    return success(data, "Cross match created successfully", 201)


@router.post("/{match_id}/result")
async def record_result(match_id: str, request: Request, user: User = Depends(RESULTS)):
    http.id_param(match_id)
    dto = http.check(await read_json(request), RESULT, {"remarks": http.trim})
    data = await run_in_threadpool(service.record_result, request.app.state.engine,
                                   context(request, user), match_id, dto)
    return success(data, "Cross match result recorded successfully")


@router.post("/{match_id}/verify")
def verify_cross_match(match_id: str, request: Request, user: User = Depends(RESULTS)):
    http.id_param(match_id)
    data = service.verify(request.app.state.engine, context(request, user), match_id)
    return success(data, "Cross match verified successfully")


@router.post("/{match_id}/cancel")
async def cancel_cross_match(match_id: str, request: Request, user: User = Depends(CREATE)):
    http.id_param(match_id)
    dto = http.check(await read_json(request), CANCEL, {"reason": http.trim})
    data = await run_in_threadpool(service.cancel, request.app.state.engine,
                                   context(request, user), match_id, dto.get("reason"))
    return success(data, "Cross match cancelled successfully")

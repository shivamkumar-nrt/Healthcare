"""Port of blood-bank-testing.controller.ts and its DTOs."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.blood_bank import http
from app.core.blood_bank.core import context
from app.core.nest_rules import parse_uuid_pipe
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.blood_bank_testing.service import blood_bank_testing_service as service
from app.modules.blood_bank_testing.dto.blood_bank_testing_dto import CHANGES, QUERY, QUERY_CHANGES, REASON, RECORD

READ = http.guard("tenant:blood_bank.testing:read")
RESULTS = http.guard("tenant:blood_bank.testing:results")
VERIFY = http.guard("tenant:blood_bank.testing:verify")

router = APIRouter(prefix="/api/v1/blood-bank/testing", tags=["tenant-blood-bank-testing"])


@router.get("")
def list_tests(request: Request, user: User = Depends(READ)):
    query = http.check_query(request, QUERY, QUERY_CHANGES)
    return paginated(*service.list_tests(request, user.tenant_id, query), "Tests retrieved")


@router.post("", status_code=201)
async def record_result(request: Request, user: User = Depends(RESULTS)):
    dto = http.check(await read_json(request), RECORD, CHANGES)
    data = await run_in_threadpool(service.record_result, request.app.state.engine,
                                   context(request, user), dto)
    return success(data, "Test result recorded")


@router.post("/units/{unit_id}/release", status_code=201)
def release_unit(unit_id: str, request: Request, user: User = Depends(VERIFY)):
    data = service.release_unit(request.app.state.engine, context(request, user),
                                parse_uuid_pipe(unit_id))
    return success(data, "Unit released")


@router.post("/units/{unit_id}/reject", status_code=201)
async def reject_unit(unit_id: str, request: Request, user: User = Depends(VERIFY)):
    dto = http.check(await read_json(request), REASON, {"reason": http.trim})
    parse_uuid_pipe(unit_id)
    data = await run_in_threadpool(service.reject_unit_manually, request.app.state.engine,
                                   context(request, user), unit_id, dto["reason"])
    return success(data, "Unit rejected")


@router.post("/{test_id}/verify", status_code=201)
def verify_test(test_id: str, request: Request, user: User = Depends(VERIFY)):
    data = service.verify(request.app.state.engine, context(request, user),
                          parse_uuid_pipe(test_id))
    return success(data, "Test result verified")


@router.post("/{test_id}/cancel", status_code=201)
async def cancel_test(test_id: str, request: Request, user: User = Depends(RESULTS)):
    dto = http.check(await read_json(request), REASON, {"reason": http.trim})
    parse_uuid_pipe(test_id)
    data = await run_in_threadpool(service.cancel, request.app.state.engine,
                                   context(request, user), test_id, dto["reason"])
    return success(data, "Test cancelled")

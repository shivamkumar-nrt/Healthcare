"""Blood bank returns controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.blood_bank import http
from app.core.blood_bank.core import context
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.blood_bank_returns.service import blood_bank_returns_service as service
from app.modules.blood_bank_returns.dto.blood_bank_returns_dto import (
    CHANGES, EVALUATE_CHANGES, FIELDS, QUERY_CHANGES, QUERY_FIELDS, evaluate_fields)

READ = http.guard("tenant:blood_bank.return:read")
CREATE = http.guard("tenant:blood_bank.return:create")
UPDATE = http.guard("tenant:blood_bank.return:update")

router = APIRouter(prefix="/api/v1/blood-bank/returns", tags=["tenant-blood-bank-returns"])


@router.get("")
def list_returns(request: Request, user: User = Depends(READ)):
    query = http.check_query(request, QUERY_FIELDS, QUERY_CHANGES)
    return paginated(*service.list_returns(request, user.tenant_id, query),
                     "Returns retrieved successfully")


@router.get("/{return_id}")
def get_return(return_id: str, request: Request, user: User = Depends(READ)):
    data = service.get(request.app.state.engine, user.tenant_id, http.id_param(return_id))
    return success(data, "Return retrieved successfully")


@router.post("", status_code=201)
async def return_unit(request: Request, user: User = Depends(CREATE)):
    dto = http.check(await read_json(request), FIELDS, CHANGES)
    data = await run_in_threadpool(service.create, request.app.state.engine,
                                   context(request, user), dto)
    return success(data, "Return recorded successfully", 201)


@router.post("/{return_id}/evaluate")
async def evaluate_return(return_id: str, request: Request, user: User = Depends(UPDATE)):
    http.id_param(return_id)
    body = await read_json(request)
    dto = http.check(body, evaluate_fields(body), EVALUATE_CHANGES)
    data = await run_in_threadpool(service.evaluate, request.app.state.engine,
                                   context(request, user), return_id, dto)
    return success(data, "Return evaluated successfully")

"""Blood requests controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request, Response
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.blood_bank import http
from app.core.blood_bank.core import context
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.blood_bank_requests.service import blood_bank_requests_service as service
from app.modules.blood_bank_requests.dto.blood_bank_requests_dto import (
    CHANGES, EDITABLE, FIELDS, LIST, PAGE_CHANGES, REASON,
)

READ = http.guard("tenant:blood_bank.request:read")
CREATE = http.guard("tenant:blood_bank.request:create")
UPDATE = http.guard("tenant:blood_bank.request:update")
APPROVE = http.guard("tenant:blood_bank.request:approve")

router = APIRouter(prefix="/api/v1/blood-bank/requests", tags=["tenant-blood-bank-requests"])


@router.get("")
def list_requests(request: Request, user: User = Depends(READ)):
    query = http.check_query(request, LIST, PAGE_CHANGES)
    return paginated(*service.list_requests(request, user.tenant_id, query),
                     "Blood requests retrieved successfully")


@router.get("/{request_id}")
def get_request(request_id: str, request: Request, user: User = Depends(READ)):
    data = service.get(request.app.state.engine, user.tenant_id, http.id_param(request_id))
    return success(data, "Blood request retrieved successfully")


@router.post("", status_code=201)
async def create_request(request: Request, response: Response, user: User = Depends(CREATE)):
    dto = http.check(await read_json(request), FIELDS, CHANGES)
    data, replayed = await run_in_threadpool(service.create, request.app.state.engine,
                                             context(request, user), dto)
    if replayed:
        response.status_code = 200
        return success(data, "Blood request already created")
    return success(data, "Blood request created successfully", 201)


@router.patch("/{request_id}")
async def update_request(request_id: str, request: Request, user: User = Depends(UPDATE)):
    http.id_param(request_id)
    dto = http.check(await read_json(request), EDITABLE, CHANGES, partial=True)
    data = await run_in_threadpool(service.update, request.app.state.engine,
                                   context(request, user), request_id, dto)
    return success(data, "Blood request updated successfully")


def _move(action, request_id: str, request: Request, user: User, done: str, *args):
    data = action(request.app.state.engine, context(request, user), request_id, *args)
    return success(data, f"Blood request {done} successfully")


@router.post("/{request_id}/submit")
def submit_request(request_id: str, request: Request, user: User = Depends(UPDATE)):
    http.id_param(request_id)
    return _move(service.submit, request_id, request, user, "submitted")


@router.post("/{request_id}/acknowledge")
def acknowledge_request(request_id: str, request: Request, user: User = Depends(APPROVE)):
    http.id_param(request_id)
    return _move(service.acknowledge, request_id, request, user, "acknowledged")


@router.post("/{request_id}/approve")
def approve_request(request_id: str, request: Request, user: User = Depends(APPROVE)):
    http.id_param(request_id)
    return _move(service.approve, request_id, request, user, "approved")


@router.post("/{request_id}/reject")
async def reject_request(request_id: str, request: Request, user: User = Depends(APPROVE)):
    http.id_param(request_id)
    dto = http.check(await read_json(request), REASON, {"reason": http.trim})
    return await run_in_threadpool(_move, service.reject, request_id, request, user,
                                   "rejected", dto["reason"])


@router.post("/{request_id}/cancel")
async def cancel_request(request_id: str, request: Request, user: User = Depends(UPDATE)):
    http.id_param(request_id)
    dto = http.check(await read_json(request), REASON, {"reason": http.trim})
    return await run_in_threadpool(_move, service.cancel, request_id, request, user,
                                   "cancelled", dto["reason"])


@router.post("/{request_id}/complete")
def complete_request(request_id: str, request: Request, user: User = Depends(UPDATE)):
    http.id_param(request_id)
    return _move(service.complete, request_id, request, user, "completed")

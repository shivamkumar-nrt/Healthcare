"""Blood bank transfers controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.blood_bank import http
from app.core.blood_bank.core import context
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.blood_bank_transfers.service import blood_bank_transfers_service as service
from app.modules.blood_bank_transfers.dto.blood_bank_transfers_dto import (
    APPROVE_FIELDS, CHANGES, CREATE_FIELDS, PAGE_CHANGES, QUERY, RECEIVE_FIELDS, REJECT_FIELDS,
    UPDATE_FIELDS)

READ = http.guard("tenant:blood_bank.transfer:read")
CREATE = http.guard("tenant:blood_bank.transfer:create")
UPDATE = http.guard("tenant:blood_bank.transfer:update")
APPROVE = http.guard("tenant:blood_bank.transfer:approve")
DISPATCH = http.guard("tenant:blood_bank.transfer:dispatch")
RECEIVE = http.guard("tenant:blood_bank.transfer:receive")

router = APIRouter(prefix="/api/v1/blood-bank/transfers", tags=["tenant-blood-bank-transfers"])


@router.get("")
def list_transfers(request: Request, user: User = Depends(READ)):
    query = http.check_query(request, QUERY, PAGE_CHANGES)
    return paginated(*service.list_transfers(request, user.tenant_id, query),
                     "Transfers retrieved successfully")


@router.get("/{transfer_id}")
def get_transfer(transfer_id: str, request: Request, user: User = Depends(READ)):
    data = service.get(request.app.state.engine, user.tenant_id, http.id_param(transfer_id))
    return success(data, "Transfer retrieved successfully")


@router.post("", status_code=201)
async def create_transfer(request: Request, user: User = Depends(CREATE)):
    body = http.check(await read_json(request), CREATE_FIELDS, CHANGES)
    data = await run_in_threadpool(service.create, request.app.state.engine,
                                   context(request, user), body)
    return success(data, "Transfer created successfully")


@router.patch("/{transfer_id}")
async def update_transfer(transfer_id: str, request: Request, user: User = Depends(UPDATE)):
    # NestJS reports the body's faults before the id's.
    body = http.check(await read_json(request), UPDATE_FIELDS, CHANGES)
    http.id_param(transfer_id)
    data = await run_in_threadpool(service.update, request.app.state.engine,
                                   context(request, user), transfer_id, body)
    return success(data, "Transfer updated successfully")


@router.post("/{transfer_id}/request", status_code=201)
def request_transfer(transfer_id: str, request: Request, user: User = Depends(CREATE)):
    data = service.submit(request.app.state.engine, context(request, user),
                          http.id_param(transfer_id))
    return success(data, "Transfer requested successfully")


@router.post("/{transfer_id}/approve", status_code=201)
async def approve_transfer(transfer_id: str, request: Request, user: User = Depends(APPROVE)):
    body = http.check(await read_json(request), APPROVE_FIELDS, CHANGES)
    http.id_param(transfer_id)
    data = await run_in_threadpool(service.approve, request.app.state.engine,
                                   context(request, user), transfer_id, body.get("remarks"))
    return success(data, "Transfer approved successfully")


@router.post("/{transfer_id}/reject", status_code=201)
async def reject_transfer(transfer_id: str, request: Request, user: User = Depends(APPROVE)):
    body = http.check(await read_json(request), REJECT_FIELDS, CHANGES)
    http.id_param(transfer_id)
    data = await run_in_threadpool(service.reject, request.app.state.engine,
                                   context(request, user), transfer_id, body["reason"])
    return success(data, "Transfer rejected successfully")


@router.post("/{transfer_id}/dispatch", status_code=201)
def dispatch_transfer(transfer_id: str, request: Request, user: User = Depends(DISPATCH)):
    data = service.dispatch(request.app.state.engine, context(request, user),
                            http.id_param(transfer_id))
    return success(data, "Transfer dispatched successfully")


@router.post("/{transfer_id}/in-transit", status_code=201)
def in_transit(transfer_id: str, request: Request, user: User = Depends(DISPATCH)):
    data = service.mark_in_transit(request.app.state.engine, context(request, user),
                                   http.id_param(transfer_id))
    return success(data, "Transfer marked in transit")


@router.post("/{transfer_id}/receive", status_code=201)
async def receive_transfer(transfer_id: str, request: Request, user: User = Depends(RECEIVE)):
    body = http.check(await read_json(request), RECEIVE_FIELDS)
    http.id_param(transfer_id)
    data = await run_in_threadpool(service.receive, request.app.state.engine,
                                   context(request, user), transfer_id, body)
    return success(data, "Transfer received successfully")


@router.post("/{transfer_id}/cancel", status_code=201)
def cancel_transfer(transfer_id: str, request: Request, user: User = Depends(UPDATE)):
    data = service.cancel(request.app.state.engine, context(request, user),
                          http.id_param(transfer_id))
    return success(data, "Transfer cancelled successfully")

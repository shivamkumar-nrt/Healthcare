from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.blood_bank import http
from app.core.blood_bank.core import context
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.blood_bank_donors.service import blood_bank_donors_service as service
from app.modules.blood_bank_donors.dto.blood_bank_donors_dto import (
    FIELDS,
    CREATE_FIELDS,
    CHANGES,
    STATUS,
    CHECK_FIELDS,
    CHECK_CHANGES,
)

READ = http.guard("tenant:blood_bank.donor:read")
CREATE = http.guard("tenant:blood_bank.donor:create")
UPDATE = http.guard("tenant:blood_bank.donor:update")
DELETE = http.guard("tenant:blood_bank.donor:delete")

router = APIRouter(prefix="/api/v1/blood-bank/donors", tags=["tenant-blood-bank-donors"])


@router.get("")
def list_donors(request: Request, user: User = Depends(READ)):
    return paginated(*service.list_donors(request, user.tenant_id),
                     "Donors retrieved successfully")


@router.get("/{donor_id}")
def get_donor(donor_id: str, request: Request, user: User = Depends(READ)):
    data = service.get(request.app.state.engine, user.tenant_id, http.id_param(donor_id))
    return success(data, "Donor retrieved successfully")


@router.get("/{donor_id}/history")
def donor_history(donor_id: str, request: Request, user: User = Depends(READ)):
    data = service.history(request.app.state.engine, user.tenant_id, http.id_param(donor_id))
    return success(data, "Donor history retrieved successfully")


@router.get("/{donor_id}/eligibility-check")
def eligibility_check(donor_id: str, request: Request, user: User = Depends(READ)):
    http.id_param(donor_id)
    query = http.check_query(request, CHECK_FIELDS, CHECK_CHANGES)
    data = service.check_eligibility(request.app.state.engine, context(request, user),
                                     donor_id, query)
    return success(data, "Donor eligibility check retrieved successfully")


@router.post("", status_code=201)
async def create_donor(request: Request, user: User = Depends(CREATE)):
    dto = http.check(await read_json(request), CREATE_FIELDS, CHANGES)
    data = await run_in_threadpool(service.create, request.app.state.engine,
                                   context(request, user), dto)
    return success(data, "Donor created successfully")


@router.patch("/{donor_id}")
async def update_donor(donor_id: str, request: Request, user: User = Depends(UPDATE)):
    http.id_param(donor_id)
    dto = http.check(await read_json(request), FIELDS, CHANGES, partial=True)
    data = await run_in_threadpool(service.update, request.app.state.engine,
                                   context(request, user), donor_id, dto)
    return success(data, "Donor updated successfully")


@router.patch("/{donor_id}/status")
async def set_donor_status(donor_id: str, request: Request, user: User = Depends(UPDATE)):
    http.id_param(donor_id)
    dto = http.check(await read_json(request), STATUS)
    data = await run_in_threadpool(service.set_status, request.app.state.engine,
                                   context(request, user), donor_id, dto["status"])
    return success(data, "Donor status updated successfully")


@router.delete("/{donor_id}")
def delete_donor(donor_id: str, request: Request, user: User = Depends(DELETE)):
    service.remove(request.app.state.engine, context(request, user), http.id_param(donor_id))
    return success(None, "Donor deleted successfully")

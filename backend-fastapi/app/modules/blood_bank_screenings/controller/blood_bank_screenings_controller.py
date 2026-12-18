"""Blood bank screenings controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.blood_bank import http
from app.core.blood_bank.core import context
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.blood_bank_screenings.service import blood_bank_screenings_service as service
from app.modules.blood_bank_screenings.dto.blood_bank_screenings_dto import (
    CANCEL_CHANGES, CANCEL_FIELDS, CHANGES, FIELDS, RESULT_CHANGES, RESULT_FIELDS)

READ = http.guard("tenant:blood_bank.screening:read")
CREATE = http.guard("tenant:blood_bank.screening:create")
VERIFY = http.guard("tenant:blood_bank.screening:verify")

router = APIRouter(prefix="/api/v1/blood-bank/screenings", tags=["tenant-blood-bank-screenings"])


@router.get("")
def list_screenings(request: Request, user: User = Depends(READ)):
    return paginated(*service.list_screenings(request, user.tenant_id),
                     "Screenings retrieved successfully")


@router.get("/{screening_id}")
def get_screening(screening_id: str, request: Request, user: User = Depends(READ)):
    data = service.get(request.app.state.engine, user.tenant_id, http.id_param(screening_id))
    return success(data, "Screening retrieved successfully")


@router.post("", status_code=201)
async def create_screening(request: Request, user: User = Depends(CREATE)):
    dto = http.check(await read_json(request), FIELDS, CHANGES)
    data = await run_in_threadpool(service.create, request.app.state.engine,
                                   context(request, user), dto)
    return success(data, "Screening created successfully")


@router.patch("/{screening_id}/result")
async def record_result(screening_id: str, request: Request, user: User = Depends(CREATE)):
    http.id_param(screening_id)
    dto = http.check(await read_json(request), RESULT_FIELDS, RESULT_CHANGES)
    data = await run_in_threadpool(service.record_result, request.app.state.engine,
                                   context(request, user), screening_id, dto)
    return success(data, "Screening result recorded successfully")


@router.post("/{screening_id}/report", status_code=201)
async def upload_report(screening_id: str, request: Request, user: User = Depends(CREATE)):
    http.id_param(screening_id)
    filename, mime_type, content = await service.read_report(request)
    data = await run_in_threadpool(service.upload_report, request.app.state.engine,
                                   context(request, user), screening_id,
                                   filename, mime_type, content)
    return success(data, "Screening report uploaded successfully")


@router.post("/{screening_id}/verify", status_code=201)
def verify_screening(screening_id: str, request: Request, user: User = Depends(VERIFY)):
    data = service.verify(request.app.state.engine, context(request, user),
                          http.id_param(screening_id))
    return success(data, "Screening verified successfully")


@router.post("/{screening_id}/cancel", status_code=201)
async def cancel_screening(screening_id: str, request: Request, user: User = Depends(CREATE)):
    http.id_param(screening_id)
    dto = http.check(await read_json(request), CANCEL_FIELDS, CANCEL_CHANGES)
    data = await run_in_threadpool(service.cancel, request.app.state.engine,
                                   context(request, user), screening_id, dto["reason"])
    return success(data, "Screening cancelled successfully")

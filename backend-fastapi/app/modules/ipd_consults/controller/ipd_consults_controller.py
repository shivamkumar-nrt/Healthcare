"""IPD consults controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import success
from app.modules.ipd_beds.service.ipd_beds_common_service import VIEW, body_dto, query_dto, uuid_param
from app.modules.ipd_consults.service import ipd_consults_service as service
from app.modules.ipd_consults.dto.ipd_consults_dto import COMPLETE_FIELDS, CREATE_FIELDS, QUEUE_FIELDS, REASON_FIELDS

ASK = require_permission("tenant:ipd.consult:request")
ANSWER = require_permission("tenant:ipd.consult:respond")
READ = require_permission(*VIEW, "tenant:ipd.consult:request", "tenant:ipd.consult:respond")

router = APIRouter(prefix="/api/v1/ipd", tags=["ipd"])


@router.get("/admissions/{admission_id}/consults")
def list_for_admission(admission_id: str, request: Request, user: User = Depends(READ)):
    data = service.list_for_admission(request, user, uuid_param(admission_id))
    return success(data, "Consults retrieved")


@router.post("/admissions/{admission_id}/consults", status_code=201)
async def raise_consult(admission_id: str, request: Request, user: User = Depends(ASK)):
    dto = await body_dto(request, CREATE_FIELDS)
    data = await run_in_threadpool(
        service.raise_consult, request, user, uuid_param(admission_id), dto)
    return success(data, "Consult requested")


@router.get("/consults")
def queue(request: Request, user: User = Depends(READ)):
    data = service.queue(request, user, query_dto(request, QUEUE_FIELDS))
    return success(data, "Consults retrieved")


@router.post("/consults/{consult_id}/accept", status_code=201)
def accept(consult_id: str, request: Request, user: User = Depends(ANSWER)):
    data = service.accept(request, user, uuid_param(consult_id))
    return success(data, "Consult accepted")


@router.post("/consults/{consult_id}/decline", status_code=201)
async def decline(consult_id: str, request: Request, user: User = Depends(ANSWER)):
    dto = await body_dto(request, REASON_FIELDS)
    data = await run_in_threadpool(
        service.decline, request, user, uuid_param(consult_id), dto)
    return success(data, "Consult declined")


@router.post("/consults/{consult_id}/complete", status_code=201)
async def complete(consult_id: str, request: Request, user: User = Depends(ANSWER)):
    dto = await body_dto(request, COMPLETE_FIELDS)
    data = await run_in_threadpool(
        service.complete, request, user, uuid_param(consult_id), dto)
    return success(data, "Consult completed")


@router.post("/consults/{consult_id}/cancel", status_code=201)
async def cancel(consult_id: str, request: Request, user: User = Depends(ASK)):
    dto = await body_dto(request, REASON_FIELDS)
    data = await run_in_threadpool(service.cancel, request, user, uuid_param(consult_id), dto)
    return success(data, "Consult withdrawn")

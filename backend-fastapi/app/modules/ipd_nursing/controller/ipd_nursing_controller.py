"""IPD nursing controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import Field, check, integer
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.ipd_beds.service.ipd_beds_common_service import VIEW, body_dto, to_number, uuid_param
from app.modules.ipd_nursing.service import ipd_nursing_service as service
from app.modules.ipd_nursing.dto.ipd_nursing_dto import (
    CREATE_PLAN_FIELDS, HANDOVER_FIELDS, IO_FIELDS, RESOLVE_FIELDS, UPDATE_PLAN_FIELDS)

READ = require_permission(*VIEW)
CARE = require_permission("tenant:ipd.nursing:care")
VITALS = require_permission("tenant:ipd.nursing:vitals")


router = APIRouter(prefix="/api/v1/ipd", tags=["ipd"])


async def _run(function, *args):
    return await run_in_threadpool(function, *args)


@router.get("/nursing/worklist")
def worklist(request: Request, user: User = Depends(READ)):
    return success(service.worklist(request, user), "Worklist retrieved")


@router.get("/admissions/{admission_id}/intake-output")
def list_io(admission_id: str, request: Request, user: User = Depends(READ)):
    data = service.list_io(request, user, uuid_param(admission_id))
    return success(data, "Fluid chart retrieved")


@router.post("/admissions/{admission_id}/intake-output", status_code=201)
async def record_io(admission_id: str, request: Request, user: User = Depends(CARE)):
    body = await read_json(request)
    body = body if isinstance(body, dict) else {}
    if "amountMl" in body:
        body["amountMl"] = to_number(body["amountMl"])
    dto = check(body, IO_FIELDS)
    data = await _run(service.record_io, request, user, uuid_param(admission_id), dto)
    return success(data, "Entry recorded")


@router.get("/admissions/{admission_id}/care-plans")
def list_care_plans(admission_id: str, request: Request, user: User = Depends(READ)):
    data = service.list_care_plans(request, user, uuid_param(admission_id))
    return success(data, "Care plans retrieved")


@router.post("/admissions/{admission_id}/care-plans", status_code=201)
async def create_care_plan(admission_id: str, request: Request, user: User = Depends(CARE)):
    dto = await body_dto(request, CREATE_PLAN_FIELDS)
    data = await _run(service.create_care_plan, request, user, uuid_param(admission_id), dto)
    return success(data, "Care plan added")


@router.patch("/care-plans/{plan_id}")
async def update_care_plan(plan_id: str, request: Request, user: User = Depends(CARE)):
    dto = await body_dto(request, UPDATE_PLAN_FIELDS)
    data = await _run(service.update_care_plan, request, user, uuid_param(plan_id), dto)
    return success(data, "Care plan updated")


@router.post("/care-plans/{plan_id}/resolve", status_code=201)
async def resolve_care_plan(plan_id: str, request: Request, user: User = Depends(CARE)):
    dto = await body_dto(request, RESOLVE_FIELDS)
    data = await _run(service.resolve_care_plan, request, user, uuid_param(plan_id), dto)
    return success(data, "Care plan resolved")


@router.get("/admissions/{admission_id}/handovers")
def list_handovers(admission_id: str, request: Request, user: User = Depends(READ)):
    data = service.list_handovers(request, user, uuid_param(admission_id))
    return success(data, "Handovers retrieved")


@router.get("/admissions/{admission_id}/handovers/draft")
def handover_draft(admission_id: str, request: Request, user: User = Depends(CARE)):
    data = service.handover_draft(request, user, uuid_param(admission_id))
    return success(data, "Draft prepared")


@router.post("/admissions/{admission_id}/handovers", status_code=201)
async def create_handover(admission_id: str, request: Request, user: User = Depends(CARE)):
    dto = await body_dto(request, HANDOVER_FIELDS)
    data = await _run(service.create_handover, request, user, uuid_param(admission_id), dto)
    return success(data, "Handover recorded")


@router.post("/handovers/{handover_id}/acknowledge", status_code=201)
def acknowledge_handover(handover_id: str, request: Request, user: User = Depends(CARE)):
    data = service.acknowledge_handover(request, user, uuid_param(handover_id))
    return success(data, "Handover acknowledged")


@router.post("/nursing-notes/{note_id}/acknowledge", status_code=201)
def acknowledge_note(note_id: str, request: Request, user: User = Depends(CARE)):
    data = service.acknowledge_note(request, user, uuid_param(note_id))
    return success(data, "Note acknowledged")


@router.patch("/admissions/{admission_id}/vitals-frequency")
async def set_vitals_frequency(admission_id: str, request: Request,
                               user: User = Depends(VITALS)):
    body = await read_json(request)
    body = body if isinstance(body, dict) else {}
    # @ValidateIf: only an explicit null skips the checks.
    if "everyMinutes" in body and body["everyMinutes"] is None:
        field = Field(optional=True)
    else:
        field = Field(*integer("everyMinutes", 15, 1440))
        if "everyMinutes" in body:
            body["everyMinutes"] = to_number(body["everyMinutes"])
    dto = check(body, {"everyMinutes": field})
    data = await _run(service.set_vitals_frequency, request, user, uuid_param(admission_id), dto)
    return success(data, "Vitals frequency saved")

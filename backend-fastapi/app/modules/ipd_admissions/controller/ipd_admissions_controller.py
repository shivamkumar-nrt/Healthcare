"""Admissions controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import Field, check
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.ipd_admissions.service import ipd_admissions_service as service
from app.modules.ipd_admissions.dto.ipd_admissions_dto import (
    CREATE_FIELDS, DISCHARGE_FIELDS, TRANSFER_FIELDS, UPDATE_FIELDS)
from app.modules.ipd_admissions.entity.ipd_admissions_entity import NUMERIC
from app.modules.ipd_beds.service.ipd_beds_common_service import VIEW, body_dto, to_number, uuid_param

READ = require_permission(*VIEW)
CREATE = require_permission("tenant:ipd.admission:create")
UPDATE = require_permission("tenant:ipd.admission:update")
TRANSFER = require_permission("tenant:ipd.admission:transfer")
DISCHARGE = require_permission("tenant:ipd.admission:discharge")


async def _admission_body(request: Request, fields: dict) -> dict:
    body = await read_json(request)
    body = body if isinstance(body, dict) else {}
    body |= {k: to_number(body[k]) for k in NUMERIC if k in body}
    if body.get("isMlc") is not True:
        # @ValidateIf: the police details are only checked on an MLC.
        fields = {**fields, "mlcNumber": Field(optional=True),
                  "mlcPoliceStation": Field(optional=True)}
    if "attendant" in fields and "attendant" not in body:
        fields = {**fields, "attendant": Field(
            (lambda v: False, "attendant should not be null or undefined"))}
    return check(body, fields)


router = APIRouter(prefix="/api/v1/ipd/admissions", tags=["ipd"])


@router.get("")
def list_admissions(request: Request, user: User = Depends(READ)):
    # A primitive @Query() parameter arrives as one string, repeats joined by commas.
    filters = {k: ",".join(request.query_params.getlist(k))
               for k in ("status", "ward", "wardId", "branchId", "limit")
               if k in request.query_params}
    data = service.list_admissions(request, user, filters)
    return success(data, "Admissions retrieved successfully")


@router.get("/{admission_id}")
def get_admission(admission_id: str, request: Request, user: User = Depends(READ)):
    data = service.get_admission(request, user, uuid_param(admission_id))
    return success(data, "Admission retrieved successfully")


@router.post("", status_code=201)
async def create_admission(request: Request, user: User = Depends(CREATE)):
    dto = await _admission_body(request, CREATE_FIELDS)
    data = await run_in_threadpool(service.create_admission, request, user, dto)
    return success(data, "Admission created successfully")


@router.patch("/{admission_id}")
async def update_admission(admission_id: str, request: Request, user: User = Depends(UPDATE)):
    dto = await _admission_body(request, UPDATE_FIELDS)
    admission_id = uuid_param(admission_id)
    data = await run_in_threadpool(service.update_admission, request, user, admission_id, dto)
    return success(data, "Admission updated successfully")


@router.post("/{admission_id}/transfer", status_code=201)
async def transfer_admission(admission_id: str, request: Request, user: User = Depends(TRANSFER)):
    dto = await body_dto(request, TRANSFER_FIELDS)
    admission_id = uuid_param(admission_id)
    data = await run_in_threadpool(service.transfer, request, user, admission_id, dto)
    return success(data, "Patient transferred successfully")


@router.post("/{admission_id}/discharge", status_code=201)
async def discharge_admission(admission_id: str, request: Request,
                              user: User = Depends(DISCHARGE)):
    dto = await body_dto(request, DISCHARGE_FIELDS)
    admission_id = uuid_param(admission_id)
    data = await run_in_threadpool(service.discharge, request, user, admission_id, dto)
    return success(data, "Patient discharged successfully")


@router.get("/{admission_id}/bed-stays")
def bed_stays(admission_id: str, request: Request, user: User = Depends(READ)):
    data = service.bed_stays(request, user, uuid_param(admission_id))
    return success(data, "Bed stays retrieved successfully")

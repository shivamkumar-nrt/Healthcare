"""IPD clinical controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import check
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.ipd_beds.service.ipd_beds_common_service import VIEW, body_dto, to_number, uuid_param
from app.modules.ipd_clinical.service import ipd_clinical_service as service
from app.modules.ipd_clinical.dto.ipd_clinical_dto import ADMINISTER_FIELDS, NOTE_FIELDS, VITAL_FIELDS
from app.modules.ipd_clinical.entity.ipd_clinical_entity import NUMERIC

READ = require_permission(*VIEW)
VITALS = require_permission("tenant:ipd.nursing:vitals")
ADMINISTER = require_permission("tenant:ipd.nursing:administer")
SECOND_CHECK = require_permission("tenant:ipd.nursing:second-check")
NOTES = require_permission("tenant:ipd.nursing:notes")

router = APIRouter(prefix="/api/v1/ipd", tags=["ipd"])


def _query(request: Request, *keys: str) -> dict:
    """Primitive @Query() parameters: one string each, repeats joined by commas."""
    return {k: ",".join(request.query_params.getlist(k))
            for k in keys if k in request.query_params}


def _admission_filter(filters: dict) -> str | None:
    """ParseUUIDPipe({optional: true})."""
    value = filters.get("admissionId")
    return None if value is None else uuid_param(value)


@router.get("/vitals")
def list_vitals(request: Request, user: User = Depends(READ)):
    q = _query(request, "admissionId", "limit")
    data = service.list_vitals(request, user, _admission_filter(q), q.get("limit") or None)
    return success(data, "Vitals retrieved successfully")


@router.post("/admissions/{admission_id}/vitals", status_code=201)
async def record_vitals(admission_id: str, request: Request, user: User = Depends(VITALS)):
    body = await read_json(request)
    body = body if isinstance(body, dict) else {}
    body |= {k: to_number(body[k]) for k in NUMERIC if k in body}
    dto = check(body, VITAL_FIELDS)
    admission_id = uuid_param(admission_id)
    data = await run_in_threadpool(service.record_vitals, request, user, admission_id, dto)
    return success(data, "Vitals recorded successfully")


@router.get("/medications")
def list_medications(request: Request, user: User = Depends(READ)):
    q = _query(request, "admissionId", "status", "limit")
    data = service.list_medications(
        request, user, _admission_filter(q), q.get("status"), q.get("limit") or None)
    return success(data, "Medications retrieved successfully")


@router.patch("/medications/{dose_id}/administer")
async def administer(dose_id: str, request: Request, user: User = Depends(ADMINISTER)):
    dto = await body_dto(request, ADMINISTER_FIELDS)
    dose_id = uuid_param(dose_id)
    data = await run_in_threadpool(service.administer, request, user, dose_id, dto)
    return success(data, "Medication updated successfully")


@router.post("/medications/{dose_id}/second-check", status_code=201)
def second_check(dose_id: str, request: Request, user: User = Depends(SECOND_CHECK)):
    data = service.second_check(request, user, uuid_param(dose_id))
    return success(data, "Dose checked successfully")


@router.get("/nursing-notes")
def list_notes(request: Request, user: User = Depends(READ)):
    q = _query(request, "admissionId", "limit")
    data = service.list_notes(request, user, _admission_filter(q), q.get("limit") or None)
    return success(data, "Nursing notes retrieved successfully")


@router.post("/admissions/{admission_id}/nursing-notes", status_code=201)
async def create_note(admission_id: str, request: Request, user: User = Depends(NOTES)):
    dto = await body_dto(request, NOTE_FIELDS)
    admission_id = uuid_param(admission_id)
    data = await run_in_threadpool(service.create_note, request, user, admission_id, dto)
    return success(data, "Nursing note added successfully")

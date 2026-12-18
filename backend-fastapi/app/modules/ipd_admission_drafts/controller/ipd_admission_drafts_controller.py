"""Admission drafts controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core.dto import Field, check
from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.ipd_admission_drafts.service import ipd_admission_drafts_service as service
from app.modules.ipd_admission_drafts.dto.ipd_admission_drafts_dto import SAVE
from app.modules.ipd_beds.service.ipd_beds_common_service import uuid_param

CREATE = require_permission("tenant:ipd.admission:create")

router = APIRouter(prefix="/api/v1/ipd/admission-drafts", tags=["ipd"])


async def _save_body(request: Request) -> dict:
    body = await read_json(request)
    fields = SAVE
    if not isinstance(body, dict) or "data" not in body:
        # @ValidateNested skips an absent value but not a null one.
        fields = {**SAVE, "data": Field((lambda v: False, "data should not be null or undefined"))}
    return check(body, fields)


@router.get("")
def list_drafts(request: Request, user: User = Depends(CREATE)):
    return success(service.list_drafts(request, user), "Drafts retrieved successfully")


@router.get("/{draft_id}")
def get_draft(draft_id: str, request: Request, user: User = Depends(CREATE)):
    data = service.get_draft(request, user, uuid_param(draft_id))
    return success(data, "Draft retrieved successfully")


@router.post("", status_code=201)
async def create_draft(request: Request, user: User = Depends(CREATE)):
    dto = await _save_body(request)
    data = await run_in_threadpool(service.create_draft, request, user, dto)
    return success(data, "Draft saved successfully")


@router.post("/from-appointment/{appointment_id}", status_code=201)
def from_appointment(appointment_id: str, request: Request, user: User = Depends(CREATE)):
    data = service.start_from_appointment(request, user, uuid_param(appointment_id))
    return success(data, "Admission started from the visit")


@router.put("/{draft_id}")
async def update_draft(draft_id: str, request: Request, user: User = Depends(CREATE)):
    dto = await _save_body(request)
    draft_id = uuid_param(draft_id)
    data = await run_in_threadpool(service.update_draft, request, user, draft_id, dto)
    return success(data, "Draft saved successfully")


@router.delete("/{draft_id}")
def remove_draft(draft_id: str, request: Request, user: User = Depends(CREATE)):
    service.remove_draft(request, user, uuid_param(draft_id))
    return success(None, "Draft discarded")

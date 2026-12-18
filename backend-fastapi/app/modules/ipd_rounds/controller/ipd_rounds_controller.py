"""IPD rounds controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import success
from app.modules.ipd_beds.service.ipd_beds_common_service import VIEW, body_dto, uuid_param
from app.modules.ipd_rounds.service import ipd_rounds_service as service
from app.modules.ipd_rounds.dto.ipd_rounds_dto import (ADDENDUM_FIELDS, NOTE_FIELDS, UPDATE_FIELDS,
                                        VISIT_FIELDS)

READ = require_permission(*VIEW)
VISIT = require_permission("tenant:ipd.rounds:visit")
NOTES = require_permission("tenant:ipd.rounds:notes")
SIGN = require_permission("tenant:ipd.rounds:sign")

router = APIRouter(prefix="/api/v1/ipd", tags=["ipd"])


@router.get("/admissions/{admission_id}/visits/summary")
def visit_summary(admission_id: str, request: Request, user: User = Depends(READ)):
    data = service.visit_summary(request, user, uuid_param(admission_id))
    return success(data, "Visit summary retrieved successfully")


@router.get("/admissions/{admission_id}/visits")
def list_visits(admission_id: str, request: Request, user: User = Depends(READ)):
    data = service.list_visits(request, user, uuid_param(admission_id))
    return success(data, "Visits retrieved successfully")


@router.post("/admissions/{admission_id}/visits", status_code=201)
async def start_visit(admission_id: str, request: Request, user: User = Depends(VISIT)):
    dto = await body_dto(request, VISIT_FIELDS)
    data = await run_in_threadpool(
        service.start_visit, request, user, uuid_param(admission_id), dto)
    return success(data, "Visit started successfully")


@router.post("/visits/{visit_id}/end", status_code=201)
def end_visit(visit_id: str, request: Request, user: User = Depends(VISIT)):
    data = service.end_visit(request, user, uuid_param(visit_id))
    return success(data, "Visit ended successfully")


@router.get("/admissions/{admission_id}/clinical-notes")
def list_notes(admission_id: str, request: Request, user: User = Depends(READ)):
    admission_id = uuid_param(admission_id)
    limit = ",".join(request.query_params.getlist("limit"))
    data = service.list_notes(request, user, admission_id, limit or None)
    return success(data, "Clinical notes retrieved successfully")


@router.post("/admissions/{admission_id}/clinical-notes", status_code=201)
async def create_note(admission_id: str, request: Request, user: User = Depends(NOTES)):
    dto = await body_dto(request, NOTE_FIELDS)
    data = await run_in_threadpool(
        service.create_note, request, user, uuid_param(admission_id), dto)
    return success(data, "Clinical note saved successfully")


@router.patch("/clinical-notes/{note_id}")
async def update_note(note_id: str, request: Request, user: User = Depends(NOTES)):
    dto = await body_dto(request, UPDATE_FIELDS)
    data = await run_in_threadpool(service.update_note, request, user, uuid_param(note_id), dto)
    return success(data, "Clinical note updated successfully")


@router.delete("/clinical-notes/{note_id}")
def delete_draft(note_id: str, request: Request, user: User = Depends(NOTES)):
    service.delete_draft(request, user, uuid_param(note_id))
    return success(None, "Draft discarded")


@router.post("/clinical-notes/{note_id}/sign", status_code=201)
def sign_note(note_id: str, request: Request, user: User = Depends(SIGN)):
    data = service.sign_note(request, user, uuid_param(note_id))
    return success(data, "Clinical note signed successfully")


@router.post("/clinical-notes/{note_id}/addenda", status_code=201)
async def add_addendum(note_id: str, request: Request, user: User = Depends(SIGN)):
    dto = await body_dto(request, ADDENDUM_FIELDS)
    data = await run_in_threadpool(
        service.add_addendum, request, user, uuid_param(note_id), dto)
    return success(data, "Addendum added successfully")

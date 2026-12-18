"""Diagnosis grading controller: HTTP routes only. Logic lives in service.py."""

from urllib.parse import unquote

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import dto
from app.common.guards.auth import User
from app.common.filters.errors import bad_request, not_found
from app.common.guards.permission_guard import require_permission
from app.core.nest_rules import params_dto
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.diagnosis_grading.service import diagnosis_grading_service as service
from app.modules.diagnosis_grading.dto.diagnosis_grading_dto import SAVE
from app.modules.diagnosis_grading.entity.diagnosis_grading_entity import (
    CATALOGUE_PERMISSIONS, CONSULTATION_PERMISSIONS, WRITE_PERMISSION)

CATALOGUE = require_permission(*CATALOGUE_PERMISSIONS)
CONSULTATION = require_permission(*CONSULTATION_PERMISSIONS)
WRITE = require_permission(WRITE_PERMISSION)


def _tenant(user: User) -> User:
    if not user.tenant_id:
        raise bad_request("Authenticated user does not belong to a tenant.")
    return user


router = APIRouter(prefix="/api/v1", tags=["diagnosis-grading"])


@router.get("/medical-masters/grading-categories")
def list_categories(user: User = Depends(CATALOGUE)):
    return success(service.categories(), "Grading categories retrieved successfully")


# `:path` because an encoded slash ("Autoimmune%2FCTD") is part of one segment to NestJS.
@router.get("/medical-masters/grading-templates/{category:path}")
def get_template(category: str, request: Request, user: User = Depends(CATALOGUE)):
    raw = request.scope.get("raw_path", b"").decode("latin-1").split("?")[0]
    segment = raw.partition("/grading-templates/")[2]
    if not segment or "/" in segment:
        raise not_found(f"Cannot GET {raw}")
    return success(service.template(unquote(segment)), "Grading template retrieved successfully")


@router.get("/appointments/{appointment_id}/diagnosis-gradings")
def list_gradings(appointment_id: str, request: Request, user: User = Depends(CONSULTATION)):
    params_dto(id=appointment_id)
    data = service.list_for_appointment(
        request.app.state.engine, _tenant(user), appointment_id)
    return success(data, "Diagnosis gradings retrieved successfully")


@router.put("/appointments/{appointment_id}/diagnosis-gradings")
async def save_gradings(appointment_id: str, request: Request, user: User = Depends(WRITE)):
    # The body's faults are reported ahead of the id's.
    body = dto.check(await read_json(request), SAVE)
    params_dto(id=appointment_id)
    data = await run_in_threadpool(
        service.save, request.app.state.engine, _tenant(user), appointment_id,
        body["diagnoses"])
    return success(data, "Diagnosis gradings saved successfully")

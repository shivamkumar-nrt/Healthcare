"""Biomedical maintenance controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import biomedical as bme
from app.core.dto import check
from app.core.ipd_second import uuid_pipe
from app.core.tenant_context import with_tenant
from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.biomedical_maintenance.service import biomedical_maintenance_service as service
from app.modules.biomedical_maintenance.dto.biomedical_maintenance_dto import (
    CALIBRATION,
    CALIBRATION_CHANGES,
    CALIBRATION_QUERY,
    CALIBRATION_QUERY_CHANGES,
    CREATE_SCHEDULE,
    EQUIPMENT_QUERY,
    PM_QUERY,
    PM_QUERY_CHANGES,
    SCHEDULE_CHANGES,
    UPDATE_SCHEDULE,
    VISIT,
    VISIT_CHANGES,
)

VIEWERS = with_tenant(require_permission(*bme.VIEW_PERMISSIONS))
MAINTAIN = with_tenant(require_permission(bme.MAINTENANCE_MANAGE))


router = APIRouter(prefix="/api/v1/biomedical", tags=["biomedical"])


async def _body(request: Request, fields: dict, changes: dict, *ids: str) -> dict:
    """The body is validated first, then the id in the path."""
    dto = check(bme.prepare(await read_json(request), changes), fields)
    uuid_pipe(*ids)
    return dto


def _query(request: Request, fields: dict, changes: dict) -> dict:
    return check(bme.prepare(bme.query_dict(request), changes), fields)


@router.get("/pm")
def schedules(request: Request, user: User = Depends(VIEWERS)):
    query = _query(request, PM_QUERY, PM_QUERY_CHANGES)
    return success(service.list_schedules(request, user, query), "PM plans retrieved")


@router.post("/pm", status_code=201)
async def schedule_add(request: Request, user: User = Depends(MAINTAIN)):
    dto = await _body(request, CREATE_SCHEDULE, SCHEDULE_CHANGES)
    return success(await run_in_threadpool(service.create_schedule, request, user, dto),
                   "PM plan added")


@router.put("/pm/{schedule_id}")
async def schedule_edit(schedule_id: str, request: Request, user: User = Depends(MAINTAIN)):
    dto = await _body(request, UPDATE_SCHEDULE, SCHEDULE_CHANGES, schedule_id)
    return success(await run_in_threadpool(
        service.update_schedule, request, user, schedule_id, dto), "PM plan saved")


@router.post("/pm/{schedule_id}/visits", status_code=201)
async def visit_record(schedule_id: str, request: Request, user: User = Depends(MAINTAIN)):
    dto = await _body(request, VISIT, VISIT_CHANGES, schedule_id)
    return success(await run_in_threadpool(
        service.record_visit, request, user, schedule_id, dto), "PM recorded")


@router.get("/pm-visits")
def visits(request: Request, user: User = Depends(VIEWERS)):
    query = _query(request, EQUIPMENT_QUERY, {})
    return success(service.list_visits(request, user, query["equipmentId"]), "PM history retrieved")


@router.get("/calibrations/status")
def calibration_status(request: Request, user: User = Depends(VIEWERS)):
    query = _query(request, CALIBRATION_QUERY, CALIBRATION_QUERY_CHANGES)
    return success(service.calibration_status(request, user, query),
                   "Calibration status retrieved")


@router.get("/calibrations")
def calibrations(request: Request, user: User = Depends(VIEWERS)):
    query = _query(request, EQUIPMENT_QUERY, {})
    return success(service.list_calibrations(request, user, query["equipmentId"]),
                   "Calibrations retrieved")


@router.post("/calibrations", status_code=201)
async def calibration_record(request: Request, user: User = Depends(MAINTAIN)):
    dto = await _body(request, CALIBRATION, CALIBRATION_CHANGES)
    return success(await run_in_threadpool(service.record_calibration, request, user, dto),
                   "Calibration recorded")

"""Theatre cases controller: HTTP routes only."""

import re

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import ipd_second as ipd
from app.common.guards.auth import User
from app.core.dto import check
from app.common.guards.permission_guard import require_permission
from app.core.jsnum import to_number
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.ipd_ot.entity import ipd_ot_entity as entity
from app.modules.ipd_ot.service import ipd_ot_service as service
from app.modules.ipd_ot.dto.ipd_ot_dto import (
    ANAESTHESIA, CANCEL, CHECKLIST, COMPLETE, INTRA_OP, SCHEDULE_FIELDS, UPDATE_FIELDS)

SCHEDULE = require_permission("tenant:ipd.ot:schedule")
RECORD = require_permission("tenant:ipd.ot:record")
READ = require_permission(
    *(f"tenant:ipd.admission:{a}" for a in ("read", "create", "update", "transfer", "discharge")),
    "tenant:ipd.ot:schedule", "tenant:ipd.ot:record")


router = APIRouter(prefix="/api/v1/ipd", tags=["ipd"])


async def _write(request: Request, user: User, record_id: str, fields: dict, function,
                 prepare=None):
    body = await read_json(request)
    if prepare and isinstance(body, dict):
        prepare(body)
    dto = check(body, fields)
    ipd.uuid_pipe(record_id)
    return await run_in_threadpool(function, request, user, record_id, dto)


def _numbers(found, *keys) -> None:
    if isinstance(found, dict):
        for key in keys:
            if key in found:
                found[key] = to_number(found[key])


def _anaesthesia_numbers(body: dict) -> None:
    _numbers(body, "asaGrade")


def _intra_op_numbers(body: dict) -> None:
    _numbers(body, "bloodLossMl")


def _charge_numbers(body: dict) -> None:
    for line in body.get("charges") if isinstance(body.get("charges"), list) else []:
        _numbers(line, "qty", "rate", "gstPercent")


def _filter_id(value: str | None) -> str | None:
    return value if value and re.fullmatch(r"[0-9a-fA-F-]{36}", value) else None


@router.get("/ot/checklists")
def checklists(user: User = Depends(READ)):
    return success(entity.CHECKLISTS, "Checklists retrieved")


@router.get("/ot/rooms")
def rooms(request: Request, user: User = Depends(READ)):
    return success(service.rooms(request, user), "Rooms retrieved")


@router.get("/ot/staff")
def staff(request: Request, user: User = Depends(SCHEDULE)):
    branch = _filter_id(request.query_params.get("branchId"))
    return success(service.staff(request, user, branch), "Staff retrieved")


@router.get("/ot/cases")
def board(request: Request, user: User = Depends(READ)):
    query = request.query_params
    data = service.board(request, user, query.get("date"), _filter_id(query.get("roomId")),
                         query.get("status"))
    return success(data, "Cases retrieved")


@router.get("/admissions/{admission_id}/ot-cases")
def for_admission(admission_id: str, request: Request, user: User = Depends(READ)):
    ipd.uuid_pipe(admission_id)
    return success(service.for_admission(request, user, admission_id), "Cases retrieved")


@router.post("/admissions/{admission_id}/ot-cases", status_code=201)
async def schedule(admission_id: str, request: Request, user: User = Depends(SCHEDULE)):
    data = await _write(request, user, admission_id, SCHEDULE_FIELDS, service.schedule)
    return success(data, "Case booked")


@router.get("/ot/cases/{case_id}")
def get(case_id: str, request: Request, user: User = Depends(READ)):
    ipd.uuid_pipe(case_id)
    return success(service.get(request, user, case_id), "Case retrieved")


@router.patch("/ot/cases/{case_id}")
async def update(case_id: str, request: Request, user: User = Depends(SCHEDULE)):
    data = await _write(request, user, case_id, UPDATE_FIELDS, service.update)
    return success(data, "Case updated")


@router.post("/ot/cases/{case_id}/cancel", status_code=201)
async def cancel(case_id: str, request: Request, user: User = Depends(SCHEDULE)):
    data = await _write(request, user, case_id, CANCEL, service.cancel)
    return success(data, "Case cancelled")


@router.put("/ot/cases/{case_id}/checklists/{phase}")
async def checklist(case_id: str, phase: str, request: Request, user: User = Depends(RECORD)):
    def save(request, user, record_id, dto):
        return service.save_checklist(request, user, record_id, phase, dto["items"])

    data = await _write(request, user, case_id, CHECKLIST, save)
    return success(data, "Checklist saved")


@router.put("/ot/cases/{case_id}/anaesthesia")
async def anaesthesia(case_id: str, request: Request, user: User = Depends(RECORD)):
    data = await _write(request, user, case_id, ANAESTHESIA, service.save_anaesthesia,
                        _anaesthesia_numbers)
    return success(data, "Record saved")


@router.put("/ot/cases/{case_id}/intra-op")
async def intra_op(case_id: str, request: Request, user: User = Depends(RECORD)):
    data = await _write(request, user, case_id, INTRA_OP, service.save_intra_op,
                        _intra_op_numbers)
    return success(data, "Record saved")


@router.post("/ot/cases/{case_id}/start", status_code=201)
def start(case_id: str, request: Request, user: User = Depends(RECORD)):
    ipd.uuid_pipe(case_id)
    return success(service.start(request, user, case_id), "Case started")


@router.post("/ot/cases/{case_id}/complete", status_code=201)
async def complete(case_id: str, request: Request, user: User = Depends(RECORD)):
    data = await _write(request, user, case_id, COMPLETE, service.complete, _charge_numbers)
    return success(data, "Case completed")

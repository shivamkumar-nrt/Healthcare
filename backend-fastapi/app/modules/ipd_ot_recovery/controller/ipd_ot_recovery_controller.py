"""Recovery room (PACU) controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import ipd_second as ipd
from app.common.guards.auth import User
from app.core.dto import check
from app.common.guards.permission_guard import require_permission
from app.core.jsnum import to_number
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.ipd_ot_recovery.service import ipd_ot_recovery_service as service
from app.modules.ipd_ot_recovery.dto.ipd_ot_recovery_dto import BOARD, DISCHARGE, OBSERVE, RECEIVE
from app.modules.ipd_ot_recovery.entity.ipd_ot_recovery_entity import ALDRETE, RANGES, SCORE_KEYS

RECORD = require_permission("tenant:ipd.ot:record")
READ = require_permission(
    *(f"tenant:ipd.admission:{a}" for a in ("read", "create", "update", "transfer", "discharge")),
    "tenant:ipd.ot:schedule", "tenant:ipd.ot:record")

router = APIRouter(prefix="/api/v1/ipd", tags=["ipd"])


async def _write(request: Request, user: User, record_id: str, fields: dict, function):
    body = await read_json(request)
    if isinstance(body, dict):
        for key in (*RANGES, *SCORE_KEYS, "temperature"):
            if key in body and key in fields:
                body[key] = to_number(body[key])
    dto = check(body, fields)
    ipd.uuid_pipe(record_id)
    return await run_in_threadpool(function, request, user, record_id, dto)


@router.get("/ot/recovery/aldrete")
def aldrete(user: User = Depends(READ)):
    return success(ALDRETE, "Aldrete score retrieved")


@router.get("/ot/recoveries")
def board(request: Request, user: User = Depends(READ)):
    query: dict = {}
    for key, value in request.query_params.multi_items():
        query[key] = [query[key], value] if key in query else value
    query = check(query, BOARD)
    data = service.board(request, user, query.get("branchId"), query.get("status"))
    return success(data, "Recovery board retrieved")


@router.get("/ot/recoveries/{recovery_id}")
def one(recovery_id: str, request: Request, user: User = Depends(READ)):
    ipd.uuid_pipe(recovery_id)
    return success(service.one(request, user, recovery_id), "Recovery record retrieved")


@router.get("/ot/cases/{case_id}/recovery")
def for_case(case_id: str, request: Request, user: User = Depends(READ)):
    ipd.uuid_pipe(case_id)
    return success(service.for_case(request, user, case_id), "Recovery record retrieved")


@router.post("/ot/cases/{case_id}/recovery", status_code=201)
async def receive(case_id: str, request: Request, user: User = Depends(RECORD)):
    data = await _write(request, user, case_id, RECEIVE, service.receive)
    return success(data, "Patient received into recovery")


@router.post("/ot/recoveries/{recovery_id}/observations", status_code=201)
async def observe(recovery_id: str, request: Request, user: User = Depends(RECORD)):
    data = await _write(request, user, recovery_id, OBSERVE, service.observe)
    return success(data, "Observation recorded")


@router.post("/ot/recoveries/{recovery_id}/discharge", status_code=201)
async def discharge(recovery_id: str, request: Request, user: User = Depends(RECORD)):
    data = await _write(request, user, recovery_id, DISCHARGE, service.discharge)
    return success(data, "Patient discharged from recovery")

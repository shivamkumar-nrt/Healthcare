"""Infection control controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import ipd_second as ipd
from app.common.guards.auth import User
from app.core.dto import check
from app.common.guards.permission_guard import require_permission
from app.core.jsnum import to_number
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.ipd_infection.service import ipd_infection_service as service
from app.modules.ipd_infection.dto.ipd_infection_dto import CASE, END, LIST_QUERY, REPORT_QUERY, REVIEWED, START

ISOLATE = require_permission("tenant:ipd.isolation:manage")
REPORT = require_permission("tenant:ipd.infection:report")
REVIEW = require_permission("tenant:ipd.infection:review")
READERS = require_permission(
    *(f"tenant:ipd.admission:{a}" for a in ("read", "create", "update", "transfer", "discharge")),
    "tenant:ipd.isolation:manage", "tenant:ipd.infection:report", "tenant:ipd.infection:review")


router = APIRouter(prefix="/api/v1/ipd", tags=["ipd"])


async def _write(request: Request, user: User, record_id: str, fields: dict, function):
    dto = check(await read_json(request), fields)
    ipd.uuid_pipe(record_id)
    return await run_in_threadpool(function, request, user, record_id, dto)


def _query(request: Request, fields: dict) -> dict:
    query: dict = {}
    for key, value in request.query_params.multi_items():
        query[key] = [*query[key], value] if isinstance(query.get(key), list) else (
            [query[key], value] if key in query else value)
    for key in ("windowDays", "minCases"):
        if key in query:
            value = query[key]
            query[key] = float("nan") if isinstance(value, list) else to_number(value)
    return check(query, fields)


@router.get("/admissions/{admission_id}/infection")
def for_admission(admission_id: str, request: Request, user: User = Depends(READERS)):
    ipd.uuid_pipe(admission_id)
    return success(service.for_admission(request, user, admission_id),
                   "Infection control retrieved")


@router.post("/admissions/{admission_id}/isolation", status_code=201)
async def start_isolation(admission_id: str, request: Request, user: User = Depends(ISOLATE)):
    data = await _write(request, user, admission_id, START, service.start_isolation)
    return success(data, "Isolation started")


@router.post("/isolation/{record_id}/end", status_code=201)
async def end_isolation(record_id: str, request: Request, user: User = Depends(ISOLATE)):
    data = await _write(request, user, record_id, END, service.end_isolation)
    return success(data, "Isolation ended")


@router.get("/isolation")
def active_isolation(request: Request, user: User = Depends(READERS)):
    query = _query(request, LIST_QUERY)
    return success(service.active_isolation(request, user, query.get("branchId")),
                   "Isolation list retrieved")


@router.post("/admissions/{admission_id}/infection-cases", status_code=201)
async def report_case(admission_id: str, request: Request, user: User = Depends(REPORT)):
    data = await _write(request, user, admission_id, CASE, service.report_case)
    return success(data, "Infection reported")


@router.post("/infection-cases/{case_id}/review", status_code=201)
async def review_case(case_id: str, request: Request, user: User = Depends(REVIEW)):
    data = await _write(request, user, case_id, REVIEWED, service.review_case)
    return success(data, "Infection reviewed")


@router.get("/infection-control/surveillance")
def surveillance(request: Request, user: User = Depends(REVIEW)):
    return success(service.surveillance(request, user, _query(request, REPORT_QUERY)),
                   "Surveillance retrieved")


@router.get("/infection-control/stewardship")
def stewardship(request: Request, user: User = Depends(REVIEW)):
    return success(service.stewardship(request, user, _query(request, REPORT_QUERY)),
                   "Antibiotic use retrieved")

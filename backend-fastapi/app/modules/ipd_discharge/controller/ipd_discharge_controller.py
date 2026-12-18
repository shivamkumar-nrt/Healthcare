"""IPD discharge controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import ipd_second as ipd
from app.common.guards.auth import User
from app.core.dto import check
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.ipd_discharge.service import ipd_discharge_service as service
from app.modules.ipd_discharge.dto.ipd_discharge_dto import ADDENDUM, BOOKING, SUMMARY
from app.modules.ipd_discharge.entity.ipd_discharge_entity import OUTCOMES

VIEW = require_permission(*(f"tenant:ipd.admission:{a}"
                            for a in ("read", "create", "update", "transfer", "discharge")))
WRITE = require_permission("tenant:ipd.rounds:notes")
SIGN = require_permission("tenant:ipd.rounds:sign")
CERTIFICATE = require_permission("tenant:ipd.billing:read", "tenant:ipd.admission:discharge")
FOLLOW_UP = require_permission("tenant:ipd.admission:discharge", "tenant:opd.appointment:booking")

router = APIRouter(prefix="/api/v1/ipd/admissions/{admission_id}/discharge", tags=["ipd"])


@router.get("")
def workflow(admission_id: str, request: Request, user: User = Depends(VIEW)):
    ipd.uuid_pipe(admission_id)
    asked = request.query_params.getlist("outcome")
    outcome = asked[0] if len(asked) == 1 and asked[0] in OUTCOMES else "Discharged"
    return success(service.workflow(request, user, admission_id, outcome),
                   "Discharge workflow retrieved")


@router.get("/draft")
def draft(admission_id: str, request: Request, user: User = Depends(WRITE)):
    ipd.uuid_pipe(admission_id)
    return success(service.draft(request, user, admission_id), "Draft prepared")


@router.put("/summary")
async def save(admission_id: str, request: Request, user: User = Depends(WRITE)):
    dto = check(await read_json(request), SUMMARY)
    ipd.uuid_pipe(admission_id)
    data = await run_in_threadpool(service.save_summary, request, user, admission_id, dto)
    return success(data, "Summary saved")


@router.post("/summary/sign", status_code=201)
def sign(admission_id: str, request: Request, user: User = Depends(SIGN)):
    ipd.uuid_pipe(admission_id)
    return success(service.sign(request, user, admission_id), "Summary signed")


@router.post("/summary/addenda", status_code=201)
async def addendum(admission_id: str, request: Request, user: User = Depends(SIGN)):
    dto = check(await read_json(request), ADDENDUM)
    ipd.uuid_pipe(admission_id)
    data = await run_in_threadpool(service.add_addendum, request, user, admission_id, dto["text"])
    return success(data, "Addendum added")


@router.get("/clearance-certificate")
def certificate(admission_id: str, request: Request, user: User = Depends(CERTIFICATE)):
    ipd.uuid_pipe(admission_id)
    return success(service.clearance_certificate(request, user, admission_id),
                   "Clearance certificate issued")


@router.post("/follow-up", status_code=201)
async def follow_up(admission_id: str, request: Request, user: User = Depends(FOLLOW_UP)):
    dto = check(await read_json(request), BOOKING)
    ipd.uuid_pipe(admission_id)
    data = await run_in_threadpool(service.book_follow_up, request, user, admission_id, dto)
    return success(data, "Follow-up booked")

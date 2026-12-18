"""In-patient pharmacy controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import ipd_second as ipd
from app.common.guards.auth import User
from app.core.dto import check
from app.common.guards.permission_guard import require_permission
from app.core.jsnum import to_number
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.ipd_pharmacy.service import ipd_pharmacy_service as service
from app.modules.ipd_pharmacy.dto.ipd_pharmacy_dto import ISSUE_FIELDS, VOID_FIELDS
from app.modules.ipd_pharmacy.entity.ipd_pharmacy_entity import ISSUE_PERMISSION

ISSUE_KEY = ISSUE_PERMISSION
ISSUE = require_permission(ISSUE_KEY)
VIEW = require_permission(
    *(f"tenant:ipd.admission:{a}" for a in ("read", "create", "update", "transfer", "discharge")),
    ISSUE_KEY)

router = APIRouter(prefix="/api/v1/ipd", tags=["ipd"])


@router.get("/pharmacy/queue")
def queue(request: Request, user: User = Depends(ISSUE)):
    return success(service.queue(request, user), "Queue retrieved")


@router.get("/pharmacy/locations")
def locations(request: Request, user: User = Depends(ISSUE)):
    return success(service.locations(request, user), "Pharmacies retrieved")


@router.post("/orders/{order_id}/issues", status_code=201)
async def issue(order_id: str, request: Request, user: User = Depends(ISSUE)):
    body = await read_json(request)
    if isinstance(body, dict) and body.get("qty") is not None:
        body["qty"] = to_number(body["qty"])
    dto = check(body, ISSUE_FIELDS)
    ipd.uuid_pipe(order_id)
    data = await run_in_threadpool(service.issue, request, user, order_id, dto)
    return success(data, "Medicine issued")


@router.post("/issues/{issue_id}/void", status_code=201)
async def void_issue(issue_id: str, request: Request, user: User = Depends(ISSUE)):
    dto = check(await read_json(request), VOID_FIELDS)
    ipd.uuid_pipe(issue_id)
    data = await run_in_threadpool(service.void_issue, request, user, issue_id, dto["reason"])
    return success(data, "Issue voided")


@router.get("/admissions/{admission_id}/ward-issues")
def ward_issues(admission_id: str, request: Request, user: User = Depends(VIEW)):
    ipd.uuid_pipe(admission_id)
    return success(service.list_for_admission(request, user, admission_id), "Issues retrieved")

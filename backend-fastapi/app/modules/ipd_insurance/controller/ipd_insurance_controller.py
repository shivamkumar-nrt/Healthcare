"""IPD insurance controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import ipd_second as ipd
from app.core.dto import check
from app.core.jsnum import to_number
from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.ipd_insurance.service import ipd_insurance_service as service
from app.modules.ipd_insurance.dto.ipd_insurance_dto import POLICY_FIELDS, PRE_AUTH_FIELDS

RAISE_KEY = "tenant:insurance.pre-authorization:create"
READ = require_permission("tenant:ipd.billing:read", "tenant:insurance.pre-authorization:read")
LINK = require_permission("tenant:ipd.admission:update", RAISE_KEY)
RAISE = require_permission(RAISE_KEY)

router = APIRouter(prefix="/api/v1/ipd", tags=["ipd"])


@router.get("/admissions/{admission_id}/insurance")
def position(admission_id: str, request: Request, user: User = Depends(READ)):
    ipd.uuid_pipe(admission_id)
    return success(service.position(request, user, admission_id),
                   "Insurance position retrieved")


@router.put("/admissions/{admission_id}/insurance/policy")
async def set_policy(admission_id: str, request: Request, user: User = Depends(LINK)):
    dto = check(await read_json(request), POLICY_FIELDS)
    ipd.uuid_pipe(admission_id)
    data = await run_in_threadpool(service.set_policy, request, user, admission_id, dto)
    return success(data, "Policy updated")


@router.post("/admissions/{admission_id}/insurance/pre-authorization", status_code=201)
async def raise_pre_authorization(admission_id: str, request: Request,
                                  user: User = Depends(RAISE)):
    body = await read_json(request)
    if isinstance(body, dict) and body.get("estimatedAmount") is not None:
        body["estimatedAmount"] = to_number(body["estimatedAmount"])
    dto = check(body, PRE_AUTH_FIELDS)
    ipd.uuid_pipe(admission_id)
    data = await run_in_threadpool(service.raise_pre_authorization, request, user, admission_id,
                                   dto)
    return success(data, "Pre-authorisation raised")

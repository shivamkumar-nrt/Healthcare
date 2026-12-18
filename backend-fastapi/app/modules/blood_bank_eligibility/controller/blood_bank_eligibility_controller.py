"""Blood bank eligibility controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.blood_bank import http
from app.core.blood_bank.core import context
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.blood_bank_eligibility.service import blood_bank_eligibility_service as service
from app.modules.blood_bank_eligibility.dto.blood_bank_eligibility_dto import CHANGES, FIELDS

READ = http.guard("tenant:blood_bank.eligibility:read")
CREATE = http.guard("tenant:blood_bank.eligibility:create")

router = APIRouter(prefix="/api/v1/blood-bank/eligibility",
                   tags=["tenant-blood-bank-eligibility"])


@router.get("")
def list_assessments(request: Request, user: User = Depends(READ)):
    return paginated(*service.list_assessments(request, user.tenant_id),
                     "Eligibility assessments retrieved successfully")


@router.get("/{assessment_id}")
def get_assessment(assessment_id: str, request: Request, user: User = Depends(READ)):
    data = service.get(request.app.state.engine, user.tenant_id, http.id_param(assessment_id))
    return success(data, "Eligibility assessment retrieved successfully")


@router.post("", status_code=201)
async def create_assessment(request: Request, user: User = Depends(CREATE)):
    dto = http.check(await read_json(request), FIELDS, CHANGES)
    data = await run_in_threadpool(service.create, request.app.state.engine,
                                   context(request, user), dto)
    return success(data, "Eligibility assessment recorded successfully")

"""Blood bank issues controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request, Response
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.blood_bank import http
from app.core.blood_bank.core import context
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.blood_bank_issues.service import blood_bank_issues_service as service
from app.modules.blood_bank_issues.dto.blood_bank_issues_dto import CHANGES, FIELDS, LIST, PAGE_CHANGES

READ = http.guard("tenant:blood_bank.issue:read")
CREATE = http.guard("tenant:blood_bank.issue:create")

router = APIRouter(prefix="/api/v1/blood-bank/issues", tags=["tenant-blood-bank-issues"])


@router.get("")
def list_issues(request: Request, user: User = Depends(READ)):
    query = http.check_query(request, LIST, PAGE_CHANGES)
    return paginated(*service.list_issues(request, user.tenant_id, query),
                     "Issues retrieved successfully")


@router.get("/{issue_id}")
def get_issue(issue_id: str, request: Request, user: User = Depends(READ)):
    data = service.get(request.app.state.engine, user.tenant_id, http.id_param(issue_id))
    return success(data, "Issue retrieved successfully")


@router.post("", status_code=201)
async def create_issue(request: Request, response: Response, user: User = Depends(CREATE)):
    dto = http.check(await read_json(request), FIELDS, CHANGES)
    data, replayed = await run_in_threadpool(service.create, request.app.state.engine,
                                             context(request, user), dto)
    if replayed:
        response.status_code = 200
        return success(data, "Blood already issued")
    return success(data, "Blood issued successfully", 201)

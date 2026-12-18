"""Port of blood-bank-components.controller.ts and its DTOs."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.blood_bank import http
from app.core.blood_bank.core import context
from app.core.nest_rules import parse_uuid_pipe
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.blood_bank_components.service import blood_bank_components_service as service
from app.modules.blood_bank_components.dto.blood_bank_components_dto import PROCESS, QUERY, QUERY_CHANGES, items

READ = http.guard("tenant:blood_bank.component:read")
CREATE = http.guard("tenant:blood_bank.component:create")

router = APIRouter(prefix="/api/v1/blood-bank/components",
                   tags=["tenant-blood-bank-components"])


@router.get("")
def list_components(request: Request, user: User = Depends(READ)):
    query = http.check_query(request, QUERY, QUERY_CHANGES)
    return paginated(*service.list_components(request, user.tenant_id, query),
                     "Components retrieved")


@router.post("/process", status_code=201)
async def process_unit(request: Request, user: User = Depends(CREATE)):
    dto = http.check(await read_json(request), PROCESS, {"components": items})
    data = await run_in_threadpool(service.process, request.app.state.engine,
                                   context(request, user), dto)
    return success(data, "Unit processed")


@router.get("/{component_id}")
def get_component(component_id: str, request: Request, user: User = Depends(READ)):
    data = service.get(request.app.state.engine, user.tenant_id, parse_uuid_pipe(component_id))
    return success(data, "Component retrieved")

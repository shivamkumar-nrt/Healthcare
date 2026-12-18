"""Blood bank reactions controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.blood_bank import http
from app.core.blood_bank.core import context
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.blood_bank_reactions.service import blood_bank_reactions_service as service
from app.modules.blood_bank_reactions.dto.blood_bank_reactions_dto import CHANGES, EDITABLE, FIELDS, QUERY_CHANGES, QUERY_FIELDS

READ = http.guard("tenant:blood_bank.reaction:read")
CREATE = http.guard("tenant:blood_bank.reaction:create")
UPDATE = http.guard("tenant:blood_bank.reaction:update")

router = APIRouter(prefix="/api/v1/blood-bank/reactions", tags=["tenant-blood-bank-reactions"])


@router.get("")
def list_reactions(request: Request, user: User = Depends(READ)):
    query = http.check_query(request, QUERY_FIELDS, QUERY_CHANGES)
    return paginated(*service.list_reactions(request, user.tenant_id, query),
                     "Transfusion reactions retrieved successfully")


@router.get("/{reaction_id}")
def get_reaction(reaction_id: str, request: Request, user: User = Depends(READ)):
    data = service.get(request.app.state.engine, user.tenant_id, http.id_param(reaction_id))
    return success(data, "Transfusion reaction retrieved successfully")


@router.post("", status_code=201)
async def report_reaction(request: Request, user: User = Depends(CREATE)):
    dto = http.check(await read_json(request), FIELDS, CHANGES)
    data = await run_in_threadpool(service.create, request.app.state.engine,
                                   context(request, user), dto)
    return success(data, "Transfusion reaction reported successfully", 201)


@router.patch("/{reaction_id}")
async def update_reaction(reaction_id: str, request: Request, user: User = Depends(UPDATE)):
    http.id_param(reaction_id)
    dto = http.check(await read_json(request), EDITABLE, CHANGES)
    data = await run_in_threadpool(service.update, request.app.state.engine,
                                   context(request, user), reaction_id, dto)
    return success(data, "Transfusion reaction updated successfully")

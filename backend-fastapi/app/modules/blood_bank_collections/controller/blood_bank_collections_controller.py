"""Blood bank collections controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.blood_bank import http
from app.core.blood_bank.core import context
from app.core.nest_rules import parse_uuid_pipe
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.blood_bank_collections.service import blood_bank_collections_service as service
from app.modules.blood_bank_collections.dto.blood_bank_collections_dto import ABORT, CHANGES, FIELDS, QUERY, QUERY_CHANGES

READ = http.guard("tenant:blood_bank.collection:read")
CREATE = http.guard("tenant:blood_bank.collection:create")
UPDATE = http.guard("tenant:blood_bank.collection:update")

router = APIRouter(prefix="/api/v1/blood-bank/collections",
                   tags=["tenant-blood-bank-collections"])


@router.get("")
def list_collections(request: Request, user: User = Depends(READ)):
    query = http.check_query(request, QUERY, QUERY_CHANGES)
    return paginated(*service.list_collections(request, user.tenant_id, query),
                     "Collections retrieved")


@router.get("/{collection_id}")
def get_collection(collection_id: str, request: Request, user: User = Depends(READ)):
    data = service.get(request.app.state.engine, user.tenant_id, parse_uuid_pipe(collection_id))
    return success(data, "Collection retrieved")


@router.post("", status_code=201)
async def create_collection(request: Request, user: User = Depends(CREATE)):
    dto = http.check(await read_json(request), FIELDS, CHANGES)
    data = await run_in_threadpool(service.create, request.app.state.engine,
                                   context(request, user), dto)
    return success(data, "Collection started")


@router.post("/{collection_id}/complete", status_code=201)
def complete_collection(collection_id: str, request: Request, user: User = Depends(UPDATE)):
    data = service.complete(request.app.state.engine, context(request, user),
                            parse_uuid_pipe(collection_id))
    return success(data, "Collection completed")


@router.post("/{collection_id}/abort", status_code=201)
async def abort_collection(collection_id: str, request: Request, user: User = Depends(UPDATE)):
    dto = http.check(await read_json(request), ABORT, {"reason": http.trim})
    parse_uuid_pipe(collection_id)
    data = await run_in_threadpool(service.abort, request.app.state.engine,
                                   context(request, user), collection_id, dto["reason"])
    return success(data, "Collection aborted")

"""Insurance queries controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core.insurance import check_branch_query, id_param, text_field, validate
from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import paginated, success
from app.common.pipes.pagination import parse_query
from app.common.pipes.validation import read_json
from app.modules.insurance_queries.service import insurance_queries_service as service
from app.modules.insurance_queries.dto.insurance_queries_dto import QUERY, SYNC

router = APIRouter(prefix="/api/v1/insurance/queries", tags=["tenant-insurance-queries"])


def _guard(action: str):
    return Depends(require_permission(f"tenant:insurance.query:{action}"))


@router.get("")
def list_rows(request: Request, user: User = _guard("read")):
    check_branch_query(request)
    rows, meta, links = service.list_rows(
        request.app.state.engine, user, request, parse_query(request))
    return paginated(rows, meta, links, "Queries retrieved successfully")


@router.get("/{row_id}")
def get_row(row_id: str, request: Request, user: User = _guard("read")):
    data = service.get(request.app.state.engine, user, id_param(row_id))
    return success(data, "Query retrieved successfully")


@router.post("", status_code=201)
async def create(request: Request, user: User = _guard("create")):
    body = validate(await read_json(request), QUERY)
    data = await run_in_threadpool(service.create, request.app.state.engine, user, request, body)
    return success(data, "Query created successfully")


@router.post("/sync-vings", status_code=201)
async def sync_vings(request: Request, user: User = _guard("create")):
    body = validate(await read_json(request), SYNC)
    data = await run_in_threadpool(
        service.sync_vings, request.app.state.engine, user, request, body)
    return success(data, "VINGS inbound queries synchronized successfully")


@router.put("/{row_id}")
async def update(row_id: str, request: Request, user: User = _guard("update")):
    body = validate(await read_json(request), QUERY)
    data = await run_in_threadpool(
        service.update, request.app.state.engine, user, request, id_param(row_id), body)
    return success(data, "Query updated successfully")


@router.delete("/{row_id}")
def remove(row_id: str, request: Request, user: User = _guard("delete")):
    data = service.remove(request.app.state.engine, user, request, id_param(row_id))
    return success(data, "Query deleted successfully")


def _with_body(name: str, handler, fields: dict, message: str) -> None:
    async def route(row_id: str, request: Request, user: User = _guard("update")):
        body = validate(await read_json(request), fields)
        data = await run_in_threadpool(
            handler, request.app.state.engine, user, request, id_param(row_id), body)
        return success(data, message)

    router.add_api_route(f"/{{row_id}}/{name}", route, methods=["POST"], status_code=201)


def _bare(name: str, handler, message: str) -> None:
    def route(row_id: str, request: Request, user: User = _guard("update")):
        data = handler(request.app.state.engine, user, request, id_param(row_id))
        return success(data, message)

    router.add_api_route(f"/{{row_id}}/{name}", route, methods=["POST"], status_code=201)


_with_body("assign", service.assign, {"assignedToName": text_field("assignedToName", 160, 1)},
           "Query assigned successfully")
_bare("start-progress", service.start_progress, "Query marked in progress")
_with_body("respond", service.respond, {"response": text_field("response", 2000, 1)},
           "Response recorded successfully")
_bare("review", service.review, "Query sent for review")
_with_body("resolve", service.resolve, {"remarks": text_field("remarks", 2000, optional=True)},
           "Query resolved successfully")
_bare("close", service.close, "Query closed successfully")

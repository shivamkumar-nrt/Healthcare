"""Insurance masters controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.core.insurance import check_branch_query, id_param, validate
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.insurance_masters.service import insurance_masters_service as service
from app.modules.insurance_masters.entity.insurance_masters_entity import Master
from app.modules.insurance_masters.service.insurance_masters_masters_service import MASTERS

router = APIRouter(prefix="/api/v1/insurance", tags=["tenant-insurance-masters"])


def _register(spec: Master) -> None:
    def guard(action: str):
        return Depends(require_permission(f"tenant:insurance.{spec.permission}:{action}"))

    path = f"/{spec.path}"
    one = f"{path}/{{row_id}}"

    def list_rows(request: Request, user: User = guard("read")):
        check_branch_query(request)
        rows, meta, links = service.list_rows(
            spec, request.app.state.engine, user, request, parse_query(request))
        return paginated(rows, meta, links, f"{spec.plural} retrieved successfully")

    def get_row(row_id: str, request: Request, user: User = guard("read")):
        data = service.get_row(spec, request.app.state.engine, user, id_param(row_id))
        return success(data, f"{spec.singular} retrieved successfully")

    async def create_row(request: Request, user: User = guard("create")):
        body = validate(await read_json(request), spec.fields, spec.numeric)
        data = await run_in_threadpool(
            service.create_row, spec, request.app.state.engine, user, request, body)
        return success(data, f"{spec.singular} created successfully")

    async def update_row(row_id: str, request: Request, user: User = guard("update")):
        body = validate(await read_json(request), spec.fields, spec.numeric)
        data = await run_in_threadpool(
            service.update_row, spec, request.app.state.engine, user, request, id_param(row_id),
            body)
        return success(data, f"{spec.singular} updated successfully")

    def delete_row(row_id: str, request: Request, user: User = guard("delete")):
        data = service.delete_row(
            spec, request.app.state.engine, user, request, id_param(row_id))
        return success(data, f"{spec.singular} deleted successfully")

    router.add_api_route(path, list_rows, methods=["GET"])
    router.add_api_route(one, get_row, methods=["GET"])
    router.add_api_route(path, create_row, methods=["POST"], status_code=201)
    router.add_api_route(one, update_row, methods=["PUT"])
    router.add_api_route(one, delete_row, methods=["DELETE"])


for _spec in MASTERS:
    _register(_spec)

"""Procedure catalogue controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User, is_uuid
from app.core.dto import check
from app.common.filters.errors import bad_request
from app.common.guards.permission_guard import require_permission
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.procedure_catalog.service import procedure_catalog_service as service
from app.modules.procedure_catalog.dto.procedure_catalog_dto import (FIELDS, SESSIONS_FIELDS, STATUS_FIELDS,
                                               SUGGESTION_FIELDS)

READ = require_permission("tenant:procedure.catalog:read")
CREATE = require_permission("tenant:procedure.catalog:create")
UPDATE = require_permission("tenant:procedure.catalog:update")
STATUS = require_permission("tenant:procedure.catalog:status")
DELETE = require_permission("tenant:procedure.catalog:delete")
EXPORT = require_permission("tenant:procedure.catalog:export")

router = APIRouter(prefix="/api/v1/procedures/catalog", tags=["tenant-procedure-catalog"])


def _procedure_id(value: str) -> str:
    if not is_uuid(value):
        raise bad_request("Id is not valid.")
    return value


def _suggestion_query(request: Request) -> dict:
    query: dict = {}
    for key, value in request.query_params.multi_items():
        query[key] = [*([query[key]] if isinstance(query[key], str) else query[key]), value] \
            if key in query else value
    if isinstance(query.get("limit"), str):  # @Type(() => Number)
        try:
            query["limit"] = float(query["limit"].strip() or 0)
        except ValueError:
            query["limit"] = float("nan")
    return check(query, SUGGESTION_FIELDS)


@router.get("")
def list_procedures(request: Request, user: User = Depends(READ)):
    branch = request.query_params.get("branchId")
    if branch is not None and not is_uuid(branch):
        raise bad_request("Validation failed (uuid is expected)")
    rows, meta, links = service.list_procedures(
        request.app.state.engine, user.tenant_id, parse_query(request), branch
    )
    return paginated(rows, meta, links, "Procedures retrieved successfully")


@router.get("/summary")
def summary(request: Request, user: User = Depends(READ)):
    data = service.get_summary(request.app.state.engine, user.tenant_id)
    return success(data, "Procedure summary retrieved successfully")


@router.get("/material-suggestions")
def material_suggestions(request: Request, user: User = Depends(READ)):
    data = service.material_suggestions(
        request.app.state.engine, user.tenant_id, _suggestion_query(request)
    )
    return success(data, "Procedure material suggestions retrieved successfully")


@router.get("/equipment-suggestions")
def equipment_suggestions(request: Request, user: User = Depends(READ)):
    data = service.equipment_suggestions(
        request.app.state.engine, user.tenant_id, _suggestion_query(request)
    )
    return success(data, "Procedure equipment suggestions retrieved successfully")


@router.get("/export")
def export_procedures(request: Request, user: User = Depends(EXPORT)):
    data = service.export_procedures(
        request.app.state.engine, user.tenant_id, request.query_params
    )
    return success(data, "Procedures exported successfully")


@router.get("/{procedure_id}")
def get_procedure(procedure_id: str, request: Request, user: User = Depends(READ)):
    data = service.get_procedure(
        request.app.state.engine, user.tenant_id, _procedure_id(procedure_id)
    )
    return success(data, "Procedure retrieved successfully")


@router.post("", status_code=201)
async def create_procedure(request: Request, user: User = Depends(CREATE)):
    dto = check(await read_json(request), FIELDS)
    data = await run_in_threadpool(service.create_procedure, request, user, dto)
    return success(data, "Procedure created successfully")


@router.put("/{procedure_id}")
async def update_procedure(procedure_id: str, request: Request, user: User = Depends(UPDATE)):
    dto = check(await read_json(request), FIELDS)
    procedure_id = _procedure_id(procedure_id)
    data = await run_in_threadpool(service.update_procedure, request, user, procedure_id, dto)
    return success(data, "Procedure updated successfully")


@router.patch("/{procedure_id}/status")
async def update_status(procedure_id: str, request: Request, user: User = Depends(STATUS)):
    dto = check(await read_json(request), STATUS_FIELDS)
    procedure_id = _procedure_id(procedure_id)
    data = await run_in_threadpool(
        service.update_status, request, user, procedure_id, dto["isActive"]
    )
    return success(data, "Procedure status updated successfully")


@router.patch("/{procedure_id}/sessions")
async def update_sessions(procedure_id: str, request: Request, user: User = Depends(UPDATE)):
    dto = check(await read_json(request), SESSIONS_FIELDS)
    procedure_id = _procedure_id(procedure_id)
    data = await run_in_threadpool(
        service.update_sessions, request, user, procedure_id, dto["sessions"]
    )
    return success(data, "Procedure sessions updated successfully")


@router.delete("/{procedure_id}")
def delete_procedure(procedure_id: str, request: Request, user: User = Depends(DELETE)):
    data = service.delete_procedure(request, user, _procedure_id(procedure_id))
    return success(data, "Procedure deleted successfully")

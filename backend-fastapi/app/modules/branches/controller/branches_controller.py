"""Branches controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User, is_uuid
from app.common.filters.errors import bad_request
from app.common.guards.permission_guard import require_permission
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.core.tabular import read_upload
from app.common.pipes.validation import read_json, validate
from app.modules.branches.service import branches_service as service
from app.modules.branches.dto.branches_dto import CREATE_FIELDS, UPDATE_FIELDS, import_fault

SIGNED_IN = require_permission()
READ = require_permission("admin:user:read", "tenant:branches:read")
USAGE = require_permission("tenant:branches:read")
CREATE = require_permission("tenant:branches:create")
UPDATE = require_permission("admin:user:update", "tenant:branches:update")
DELETE = require_permission("admin:user:update", "tenant:branches:delete")
IMPORT = require_permission("tenant:branches:import")

router = APIRouter(prefix="/api/v1/branches", tags=["tenant-branches"])


def _branch_id(value: str) -> str:
    if not is_uuid(value):
        raise bad_request("Id is not valid.")
    return value


@router.get("/meta/options")
def options(request: Request, user: User = Depends(SIGNED_IN)):
    data = service.list_options(request.app.state.engine, user)
    return success(data, "Branch options retrieved successfully")


@router.get("/meta/usage")
def usage(request: Request, user: User = Depends(USAGE)):
    data = service.get_usage(request.app.state.engine, user)
    return success(data, "Branch usage retrieved successfully")


@router.get("")
def list_branches(request: Request, user: User = Depends(READ)):
    rows, meta, links = service.list_branches(
        request.app.state.engine, user, parse_query(request)
    )
    return paginated(rows, meta, links, "Branches retrieved successfully")


@router.get("/import-template")
def import_template(request: Request, user: User = Depends(IMPORT)):
    data = service.import_template(request.query_params.get("format"))
    return success(data, "Branch import template retrieved successfully")


@router.post("/import", status_code=201)
async def import_branches(request: Request, user: User = Depends(IMPORT)):
    filename, content = await read_upload(request)
    data = await run_in_threadpool(
        service.import_branches, request.app.state.engine, user, filename, content, import_fault
    )
    return success(data, "Branches imported successfully")


@router.get("/{branch_id}")
def get_branch(branch_id: str, request: Request, user: User = Depends(READ)):
    data = service.get_branch(request.app.state.engine, user, _branch_id(branch_id))
    return success(data, "Branch retrieved successfully")


@router.post("", status_code=201)
async def create_branch(request: Request, user: User = Depends(CREATE)):
    dto = validate(await read_json(request), CREATE_FIELDS)
    data = await run_in_threadpool(service.create_branch, request.app.state.engine, user, dto)
    return success(data, "Branch created successfully")


@router.put("/{branch_id}")
async def update_branch(branch_id: str, request: Request, user: User = Depends(UPDATE)):
    dto = validate(await read_json(request), UPDATE_FIELDS, partial=True)
    branch_id = _branch_id(branch_id)
    data = await run_in_threadpool(
        service.update_branch, request.app.state.engine, user, branch_id, dto
    )
    return success(data, "Branch updated successfully")


@router.delete("/{branch_id}")
def delete_branch(branch_id: str, request: Request, user: User = Depends(DELETE)):
    data = service.delete_branch(request.app.state.engine, user, _branch_id(branch_id))
    return success(data, "Branch deleted successfully")

"""Procedure packages controller: HTTP routes only. Logic lives in service.py."""

import math

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User, is_uuid
from app.core.dto import check
from app.common.filters.errors import bad_request
from app.common.guards.permission_guard import require_permission
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.procedure_packages.service import procedure_packages_service as service
from app.modules.procedure_packages.dto.procedure_packages_dto import BRANCH, FIELDS, NUMERIC, STATUS_FIELDS

READ = require_permission("tenant:procedure.packages:read")
CREATE = require_permission("tenant:procedure.packages:create")
UPDATE = require_permission("tenant:procedure.packages:update")
STATUS = require_permission("tenant:procedure.packages:status")
DELETE = require_permission("tenant:procedure.packages:delete")

router = APIRouter(prefix="/api/v1/procedures/packages", tags=["tenant-procedure-packages"])


def _package_id(value: str) -> str:
    if not is_uuid(value):
        raise bad_request("Id is not valid.")
    return value


def _number(value):
    """class-transformer's @Type(() => Number)."""
    if value is None or isinstance(value, (list, dict)):
        return value
    try:
        return float(value.strip() or 0) if isinstance(value, str) else float(value)
    except ValueError:
        return math.nan


async def _body(request: Request, creating: bool) -> dict:
    body = await read_json(request)
    if isinstance(body, dict):
        body = body | {k: _number(body[k]) for k in NUMERIC if k in body}
    else:
        body = {}
    # An update may leave the branch out; sending it as null is still checked.
    branch = BRANCH if creating or "branchId" in body else {}
    return check(body, branch | FIELDS)


@router.get("")
def list_packages(request: Request, user: User = Depends(READ)):
    rows, meta, links = service.list_packages(request, user, parse_query(request))
    return paginated(rows, meta, links, "Procedure packages retrieved successfully")


@router.get("/summary")
def summary(request: Request, user: User = Depends(READ)):
    return success(service.get_summary(request, user),
                   "Procedure package summary retrieved successfully")


@router.get("/{package_id}")
def get_package(package_id: str, request: Request, user: User = Depends(READ)):
    data = service.get_package(request.app.state.engine, user.tenant_id, _package_id(package_id))
    return success(data, "Procedure package retrieved successfully")


@router.post("", status_code=201)
async def create_package(request: Request, user: User = Depends(CREATE)):
    dto = await _body(request, creating=True)
    data = await run_in_threadpool(service.create_package, request, user, dto)
    return success(data, "Procedure package created successfully")


@router.put("/{package_id}")
async def update_package(package_id: str, request: Request, user: User = Depends(UPDATE)):
    dto = await _body(request, creating=False)
    package_id = _package_id(package_id)
    data = await run_in_threadpool(service.update_package, request, user, package_id, dto)
    return success(data, "Procedure package updated successfully")


@router.patch("/{package_id}/status")
async def update_status(package_id: str, request: Request, user: User = Depends(STATUS)):
    dto = check(await read_json(request), STATUS_FIELDS)
    package_id = _package_id(package_id)
    data = await run_in_threadpool(
        service.update_status, request, user, package_id, dto["isActive"]
    )
    return success(data, "Procedure package status updated successfully")


@router.delete("/{package_id}")
def delete_package(package_id: str, request: Request, user: User = Depends(DELETE)):
    data = service.delete_package(request, user, _package_id(package_id))
    return success(data, "Procedure package deleted successfully")

"""Departments controller: HTTP routes only. Logic lives in the service layer."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User, is_uuid
from app.common.filters.errors import bad_request
from app.common.guards.permission_guard import require_permission
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.core.tabular import read_upload
from app.common.pipes.validation import read_json, validate
from app.modules.departments.service import departments_service as service
from app.modules.departments.dto.departments_dto import DEPARTMENT_BODY

SIGNED_IN = require_permission()
READ = require_permission("admin:user:read", "tenant:departments:read")
IMPORT = require_permission("admin:user:update", "tenant:departments:import")

router = APIRouter(prefix="/api/v1/departments", tags=["tenant-departments"])


def _department_id(value: str) -> str:
    if not is_uuid(value):
        raise bad_request("Id is not valid.")
    return value


@router.get("/meta/options")
def options(request: Request, user: User = Depends(SIGNED_IN)):
    data = service.list_options(request.app.state.engine, user.tenant_id)
    return success(data, "Department options retrieved successfully")


@router.get("")
def list_departments(request: Request, user: User = Depends(READ)):
    rows, meta, links = service.list_departments(
        request.app.state.engine, user.tenant_id, parse_query(request)
    )
    return paginated(rows, meta, links, "Departments retrieved successfully")


@router.get("/summary")
def summary(request: Request, user: User = Depends(READ)):
    data = service.get_summary(request.app.state.engine, user.tenant_id)
    return success(data, "Departments summary retrieved successfully")


@router.get("/import-template")
def import_template(request: Request, user: User = Depends(IMPORT)):
    data = service.import_template(request.query_params.get("format"))
    return success(data, "Department import template retrieved successfully")


@router.post("/import", status_code=201)
async def import_departments(request: Request, user: User = Depends(IMPORT)):
    filename, content = await read_upload(request)
    data = await run_in_threadpool(
        service.import_departments, request.app.state.engine, user.tenant_id, filename, content
    )
    return success(data, "Departments imported successfully")


@router.get("/{department_id}")
def get_department(department_id: str, request: Request, user: User = Depends(READ)):
    data = service.get_department(
        request.app.state.engine, user.tenant_id, _department_id(department_id)
    )
    return success(data, "Department retrieved successfully")


@router.post("", status_code=201)
async def create_department(
    request: Request,
    user: User = Depends(require_permission("admin:user:update", "tenant:departments:create")),
):
    dto = validate(await read_json(request), DEPARTMENT_BODY)
    data = await run_in_threadpool(
        service.create_department, request.app.state.engine, user.tenant_id, dto
    )
    return success(data, "Department created successfully")


@router.put("/{department_id}")
async def update_department(
    department_id: str, request: Request,
    user: User = Depends(require_permission("admin:user:update", "tenant:departments:update")),
):
    dto = validate(await read_json(request), DEPARTMENT_BODY)
    department_id = _department_id(department_id)
    data = await run_in_threadpool(
        service.update_department, request.app.state.engine, user.tenant_id, department_id, dto
    )
    return success(data, "Department updated successfully")


@router.delete("/{department_id}")
def delete_department(
    department_id: str, request: Request,
    user: User = Depends(require_permission("admin:user:update", "tenant:departments:delete")),
):
    data = service.delete_department(
        request.app.state.engine, user.tenant_id, _department_id(department_id)
    )
    return success(data, "Department deleted successfully")

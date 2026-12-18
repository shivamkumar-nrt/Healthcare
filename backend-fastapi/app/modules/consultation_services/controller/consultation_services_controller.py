"""Consultation services controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User, is_uuid
from app.core.dto import check
from app.common.filters.errors import bad_request
from app.common.guards.permission_guard import require_permission
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.consultation_services.service import consultation_services_service as service
from app.modules.consultation_services.dto.consultation_services_dto import FIELDS, STATUS_FIELDS

# Reception picks services onto a booking without master-data rights.
READ = require_permission("tenant:medical-masters.services:read", "tenant:opd.appointment:booking")
CREATE = require_permission("tenant:medical-masters.services:create")
UPDATE = require_permission("tenant:medical-masters.services:update")
DELETE = require_permission("tenant:medical-masters.services:delete")

router = APIRouter(prefix="/api/v1/consultation-services", tags=["tenant-consultation-services"])


def _service_id(value: str) -> str:
    if not is_uuid(value):
        raise bad_request("Id is not valid.")
    return value


@router.get("")
def list_services(request: Request, user: User = Depends(READ)):
    branch = request.query_params.get("branchId")
    if branch is not None and not is_uuid(branch):
        raise bad_request("Validation failed (uuid is expected)")
    rows, meta, links = service.list_services(
        request.app.state.engine, user.tenant_id, parse_query(request), branch
    )
    return paginated(rows, meta, links, "Consultation services retrieved successfully")


@router.get("/{service_id}")
def get_service(service_id: str, request: Request, user: User = Depends(READ)):
    data = service.get_service(request.app.state.engine, user.tenant_id, _service_id(service_id))
    return success(data, "Consultation service retrieved successfully")


@router.post("", status_code=201)
async def create_service(request: Request, user: User = Depends(CREATE)):
    dto = check(await read_json(request), FIELDS)
    data = await run_in_threadpool(
        service.create_service, request.app.state.engine, user.tenant_id, dto
    )
    return success(data, "Consultation service created successfully")


@router.put("/{service_id}")
async def update_service(service_id: str, request: Request, user: User = Depends(UPDATE)):
    dto = check(await read_json(request), FIELDS, partial=True)
    service_id = _service_id(service_id)
    data = await run_in_threadpool(
        service.update_service, request.app.state.engine, user.tenant_id, service_id, dto
    )
    return success(data, "Consultation service updated successfully")


@router.patch("/{service_id}/status")
async def update_status(service_id: str, request: Request, user: User = Depends(UPDATE)):
    dto = check(await read_json(request), STATUS_FIELDS)
    service_id = _service_id(service_id)
    data = await run_in_threadpool(
        service.update_status, request.app.state.engine, user.tenant_id, service_id,
        dto["isActive"],
    )
    return success(data, "Consultation service status updated successfully")


@router.delete("/{service_id}")
def delete_service(service_id: str, request: Request, user: User = Depends(DELETE)):
    service.delete_service(request.app.state.engine, user.tenant_id, _service_id(service_id))
    return success(None, "Consultation service deleted successfully")

"""Clinic holidays controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User, is_uuid
from app.common.filters.errors import bad_request
from app.common.guards.permission_guard import require_permission
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json, validate
from app.modules.clinic_holidays.service import clinic_holidays_service as service
from app.modules.clinic_holidays.dto.clinic_holidays_dto import FIELDS, IMPACT_FIELDS

READ = require_permission("tenant:holidays:read", "tenant:opd.appointment:booking")

router = APIRouter(prefix="/api/v1/clinic-holidays", tags=["tenant-clinic-holidays"])


def _active_branch(request: Request) -> str | None:
    return request.headers.get("x-active-branch-id")


def _holiday_id(value: str) -> str:
    if not is_uuid(value):
        raise bad_request("Id is not valid.")
    return value


@router.get("")
def list_holidays(request: Request, user: User = Depends(READ)):
    rows, meta, links = service.list_holidays(
        request.app.state.engine, user, _active_branch(request), parse_query(request)
    )
    return paginated(rows, meta, links, "Clinic holidays retrieved successfully")


@router.get("/impact")
def impact(request: Request, user: User = Depends(READ)):
    query = validate(dict(request.query_params), IMPACT_FIELDS)
    data = service.preview_impact(request.app.state.engine, user, _active_branch(request), query)
    return success(data, "Clinic holiday impact retrieved successfully")


@router.get("/{holiday_id}")
def get_holiday(holiday_id: str, request: Request, user: User = Depends(READ)):
    data = service.get_holiday(request.app.state.engine, user, _holiday_id(holiday_id))
    return success(data, "Clinic holiday retrieved successfully")


@router.post("", status_code=201)
async def create_holiday(
    request: Request, user: User = Depends(require_permission("tenant:holidays:create"))
):
    dto = validate(await read_json(request), FIELDS)
    data = await run_in_threadpool(
        service.create_holiday, request.app.state.engine, user, _active_branch(request), dto
    )
    return success(data, "Clinic holiday created successfully")


@router.put("/{holiday_id}")
async def update_holiday(
    holiday_id: str, request: Request,
    user: User = Depends(require_permission("tenant:holidays:update")),
):
    dto = validate(await read_json(request), FIELDS)
    holiday_id = _holiday_id(holiday_id)
    data = await run_in_threadpool(
        service.update_holiday, request.app.state.engine, user, _active_branch(request),
        holiday_id, dto,
    )
    return success(data, "Clinic holiday updated successfully")


@router.delete("/{holiday_id}")
def delete_holiday(
    holiday_id: str, request: Request,
    user: User = Depends(require_permission("tenant:holidays:delete")),
):
    data = service.delete_holiday(request.app.state.engine, user, _holiday_id(holiday_id))
    return success(data, "Clinic holiday deleted successfully")

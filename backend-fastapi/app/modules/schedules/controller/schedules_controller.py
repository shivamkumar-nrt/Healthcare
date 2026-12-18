"""Schedules controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import dto
from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.core.nest_rules import params_dto, query_object
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.schedules.service import schedules_service as service
from app.modules.schedules.dto.schedules_dto import LEAVE, LEAVE_QUERY, LEAVE_UPDATE, SCHEDULE

READ = require_permission(
    "tenant:schedule:read", "tenant:opd.appointment:booking",
    "tenant:opd.consultation:emr", "tenant:opd.consultation:view",
)

router = APIRouter(prefix="/api/v1/schedules", tags=["schedules"])


@router.get("/meta/doctors")
def list_doctors(request: Request, user: User = Depends(READ)):
    data = service.list_doctors(request, user, request.query_params.get("branchId"))
    return success(data, "Schedule doctors retrieved successfully")


@router.get("/meta/departments")
def list_departments(request: Request, user: User = Depends(READ)):
    data = service.list_departments(request.app.state.engine, user.tenant_id)
    return success(data, "Schedule departments retrieved successfully")


@router.get("/meta/branches")
def list_branches(request: Request, user: User = Depends(READ)):
    data = service.list_branches(request.app.state.engine, user)
    return success(data, "Schedule branches retrieved successfully")


@router.get("")
def list_schedules(request: Request, user: User = Depends(READ)):
    rows, meta, links = service.list_schedules(request, user, parse_query(request))
    return paginated(rows, meta, links, "Schedules retrieved successfully")


@router.get("/leaves")
def list_leaves(request: Request, user: User = Depends(READ)):
    query = dto.check(query_object(request), LEAVE_QUERY)
    data = service.list_leaves(request.app.state.engine, user.tenant_id,
                               query.get("doctorId"), query.get("status"))
    return success(data, "Schedule leave requests retrieved successfully")


@router.get("/leaves/{leave_id}")
def get_leave(leave_id: str, request: Request, user: User = Depends(READ)):
    params_dto(id=leave_id)
    data = service.get_leave(request.app.state.engine, user.tenant_id, leave_id)
    return success(data, "Schedule leave request retrieved successfully")


@router.post("/leaves", status_code=201)
async def create_leave(request: Request, user: User = Depends(READ)):
    body = dto.check(await read_json(request), LEAVE)
    data = await run_in_threadpool(service.create_leave, request.app.state.engine, user, body)
    return success(data, "Schedule leave request created successfully")


@router.patch("/leaves/{leave_id}")
async def update_leave(leave_id: str, request: Request, user: User = Depends(READ)):
    # The body's faults are reported ahead of the id's.
    body = dto.check(await read_json(request), LEAVE_UPDATE)
    params_dto(id=leave_id)
    data = await run_in_threadpool(
        service.update_leave, request.app.state.engine, user, leave_id, body)
    return success(data, "Schedule leave request updated successfully")


@router.delete("/leaves/{leave_id}")
def cancel_leave(leave_id: str, request: Request, user: User = Depends(READ)):
    params_dto(id=leave_id)
    data = service.cancel_leave(request.app.state.engine, user, leave_id)
    return success(data, "Schedule leave request cancelled successfully")


@router.get("/{schedule_id}")
def get_schedule(schedule_id: str, request: Request, user: User = Depends(READ)):
    params_dto(id=schedule_id)
    data = service.get_schedule(request.app.state.engine, user, schedule_id)
    return success(data, "Schedule retrieved successfully")


@router.post("", status_code=201)
async def create_schedule(
    request: Request, user: User = Depends(require_permission("tenant:schedule:create")),
):
    body = dto.check(await read_json(request), SCHEDULE)
    data = await run_in_threadpool(service.create_schedule, request.app.state.engine, user, body)
    return success(data, "Schedule created successfully")


@router.put("/{schedule_id}")
async def update_schedule(
    schedule_id: str, request: Request,
    user: User = Depends(require_permission("tenant:schedule:update")),
):
    # The body's faults are reported ahead of the id's.
    body = dto.check(await read_json(request), SCHEDULE)
    params_dto(id=schedule_id)
    data = await run_in_threadpool(
        service.update_schedule, request.app.state.engine, user, schedule_id, body)
    return success(data, "Schedule updated successfully")


@router.patch("/{schedule_id}/archive")
def archive_schedule(
    schedule_id: str, request: Request,
    user: User = Depends(require_permission("tenant:schedule:delete")),
):
    params_dto(id=schedule_id)
    data = service.archive_schedule(request.app.state.engine, user, schedule_id)
    return success(data, "Schedule archived successfully")

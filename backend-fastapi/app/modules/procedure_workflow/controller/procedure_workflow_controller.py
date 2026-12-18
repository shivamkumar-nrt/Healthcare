"""Controller: routes of procedure-workflow.controller.ts and procedure-bookings.controller.ts.

A body's faults are reported before the path's, as NestJS answers.
"""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import dto
from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.procedure_workflow.dto import procedure_workflow_dto as dtos
from app.modules.procedure_workflow.service import procedure_workflow_service as service

router = APIRouter(prefix="/api/v1/procedures", tags=["tenant-procedure-workflow"])


def _may(action: str):
    return require_permission(f"tenant:procedure.workflow:{action}")


def _engine(request: Request):
    return request.app.state.engine


def _one(entry_id: str) -> str:
    dto.check({"id": entry_id}, {"id": dto.Field(*dto.uuid_value("id"))})
    return entry_id


def _checked(fields: dict):
    return lambda body: dto.check(body, fields)


@router.get("/scheduled")
def list_scheduled(request: Request, user: User = Depends(_may("read"))):
    rows, meta, links = service.list_cases(_engine(request), user, parse_query(request))
    return paginated(rows, meta, links, "Scheduled procedures retrieved successfully")


@router.get("/scheduled/log")
def list_log(request: Request, user: User = Depends(_may("read"))):
    rows, meta, links = service.list_log(_engine(request), request, user, parse_query(request))
    return paginated(rows, meta, links, "Procedure log retrieved successfully")


@router.get("/scheduled/{case_id}")
def get_scheduled(case_id: str, request: Request, user: User = Depends(_may("read"))):
    data = service.get_case(_engine(request), user.tenant_id, _one(case_id))
    return success(data, "Scheduled procedure retrieved successfully")


@router.post("/scheduled", status_code=201)
async def create_scheduled(request: Request, user: User = Depends(_may("create"))):
    body = dto.check(await read_json(request), dtos.CREATE_CASE)
    data = await run_in_threadpool(service.create_case, request, user, body)
    return success(data, "Scheduled procedure created successfully")


def _change(method: str, path: str, action: str, check, handler, message: str) -> None:
    async def endpoint(case_id: str, request: Request, user: User = Depends(_may(action))):
        body = check(await read_json(request))
        data = await run_in_threadpool(handler, request, user, _one(case_id), body)
        return success(data, message)

    router.add_api_route(path, endpoint, methods=[method], name=handler.__name__)


_change("PUT", "/scheduled/{case_id}", "update", dtos.update_case, service.update_case,
        "Scheduled procedure updated successfully")
_change("PATCH", "/scheduled/{case_id}/reschedule", "update", _checked(dtos.RESCHEDULE),
        service.reschedule_case, "Scheduled procedure moved successfully")
_change("PATCH", "/scheduled/{case_id}/status", "status", _checked(dtos.STATUS),
        service.update_status, "Scheduled procedure status updated successfully")
_change("PATCH", "/scheduled/{case_id}/equipment", "update", _checked(dtos.EQUIPMENT),
        service.update_equipment, "Scheduled procedure equipment updated successfully")
_change("PATCH", "/scheduled/{case_id}/usage", "update", _checked(dtos.USAGE),
        service.save_usage, "Scheduled procedure usage updated successfully")


@router.post("/bookings", status_code=201)
async def create_booking(request: Request, user: User = Depends(_may("create"))):
    body = dto.check(await read_json(request), dtos.CREATE_BOOKING)
    data = await run_in_threadpool(service.create_booking, request, user, body)
    return success(data, "Procedure booking created successfully")


@router.get("/bookings/{booking_id}")
def get_booking(booking_id: str, request: Request, user: User = Depends(_may("read"))):
    data = service.get_booking(_engine(request), user.tenant_id, _one(booking_id))
    return success(data, "Procedure booking retrieved successfully")

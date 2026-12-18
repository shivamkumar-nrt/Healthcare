"""Report builder controller: the builder, saved reports and schedules."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import dto
from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.core.nest_rules import params_dto
from app.core.pharmacy_core2 import PREFIX
from app.core.pharmacy_http import ok, query_dto, read_body
from app.common.guards.route_throttle import throttled
from app.modules.pharmacy_report_builder.entity import pharmacy_report_builder_registry_entity as registry
from app.modules.pharmacy_report_builder.service import pharmacy_report_builder_service as service
from app.modules.pharmacy_report_builder.dto.pharmacy_report_builder_dto import (
    CREATE_SCHEDULE, EXPORT, RUN, RUN_SAVED, SAVE, UPDATE, UPDATE_SCHEDULE,
)

GUARD = require_permission(registry.BUILDER, registry.ACCOUNTING)
_EXPORT_LIMIT, _RUN_LIMIT = throttled(20, 60), throttled(5, 60)


def _throttled_guard(limiter):
    """This route's own limit instead of the global one, then the usual guards."""
    def dependency(request: Request) -> User:
        limiter(request)
        return GUARD(request, None)

    return dependency


router = APIRouter(prefix=f"{PREFIX}/report-builder", tags=["tenant-pharmacy-report-builder"])


def _scoped(request: Request, user: User) -> dict:
    """The branch-scope interceptor, which every route of this controller runs."""
    return query_dto(request, user)


@router.get("/datasets")
def datasets(request: Request, user: User = Depends(GUARD)):
    _scoped(request, user)
    return ok(service.catalogue(request, user), "Report datasets retrieved")


@router.post("/preview", status_code=201)
async def preview(request: Request, user: User = Depends(GUARD)):
    _scoped(request, user)
    body = await read_body(request, RUN)
    return ok(await run_in_threadpool(service.preview, request, user, body), "Report generated")


@router.get("/reports")
def list_reports(request: Request, user: User = Depends(GUARD)):
    _scoped(request, user)
    return service.list_definitions(request, user)


@router.get("/reports/{row_id}")
def get_report(row_id: str, request: Request, user: User = Depends(GUARD)):
    _scoped(request, user)
    params_dto(id=row_id)
    return ok(service.get_definition(request, user, row_id), "Saved report retrieved")


@router.post("/reports", status_code=201)
async def create_report(request: Request, user: User = Depends(GUARD)):
    _scoped(request, user)
    body = await read_body(request, SAVE)
    return ok(await run_in_threadpool(service.create_definition, request, user, body),
              "Report saved")


@router.patch("/reports/{row_id}")
async def update_report(row_id: str, request: Request, user: User = Depends(GUARD)):
    _scoped(request, user)
    body = await read_body(request, UPDATE)
    params_dto(id=row_id)
    return ok(await run_in_threadpool(service.update_definition, request, user, row_id, body),
              "Report updated")


@router.delete("/reports/{row_id}")
def delete_report(row_id: str, request: Request, user: User = Depends(GUARD)):
    _scoped(request, user)
    params_dto(id=row_id)
    service.delete_definition(request, user, row_id)
    return ok(None, "Report deleted")


@router.post("/reports/{row_id}/run", status_code=201)
async def run_report(row_id: str, request: Request, user: User = Depends(GUARD)):
    _scoped(request, user)
    body = await read_body(request, RUN_SAVED)
    params_dto(id=row_id)
    return ok(await run_in_threadpool(service.run_definition, request, user, row_id, body),
              "Report generated")


@router.get("/reports/{row_id}/export")
def export_report(row_id: str, request: Request,
                  user: User = Depends(_throttled_guard(_EXPORT_LIMIT))):
    query = _scoped(request, user)
    dto.check(query, EXPORT)  # a query fault is reported before the id's
    params_dto(id=row_id)
    return ok(service.export_definition(request, user, row_id, query), "Report exported")


@router.get("/schedules")
def list_schedules(request: Request, user: User = Depends(GUARD)):
    _scoped(request, user)
    return service.list_schedules(request, user)


@router.get("/schedules/{row_id}")
def get_schedule(row_id: str, request: Request, user: User = Depends(GUARD)):
    _scoped(request, user)
    params_dto(id=row_id)
    return ok(service.get_schedule(request, user, row_id), "Report schedule retrieved")


@router.post("/schedules", status_code=201)
async def create_schedule(request: Request, user: User = Depends(GUARD)):
    _scoped(request, user)
    body = await read_body(request, CREATE_SCHEDULE)
    return ok(await run_in_threadpool(service.create_schedule, request, user, body),
              "Report schedule created")


@router.patch("/schedules/{row_id}")
async def update_schedule(row_id: str, request: Request, user: User = Depends(GUARD)):
    _scoped(request, user)
    body = await read_body(request, UPDATE_SCHEDULE)
    params_dto(id=row_id)
    return ok(await run_in_threadpool(service.update_schedule, request, user, row_id, body),
              "Report schedule updated")


@router.delete("/schedules/{row_id}")
def delete_schedule(row_id: str, request: Request, user: User = Depends(GUARD)):
    _scoped(request, user)
    params_dto(id=row_id)
    service.delete_schedule(request, user, row_id)
    return ok(None, "Report schedule deleted")


@router.post("/schedules/{row_id}/run-now", status_code=201)
def run_schedule_now(row_id: str, request: Request,
                     user: User = Depends(_throttled_guard(_RUN_LIMIT))):
    _scoped(request, user)
    params_dto(id=row_id)
    return ok(service.run_now(request, user, row_id), "Report schedule run")


@router.get("/schedules/{row_id}/runs")
def list_runs(row_id: str, request: Request, user: User = Depends(GUARD)):
    _scoped(request, user)
    params_dto(id=row_id)
    return service.list_runs(request, user, row_id)

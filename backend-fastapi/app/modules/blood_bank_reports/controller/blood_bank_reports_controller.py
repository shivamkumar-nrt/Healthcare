"""Blood bank reports controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request, Response

from app.common.guards.auth import User
from app.core.blood_bank import http
from app.core.blood_bank.core import context
from app.common.guards.permission_guard import require_permission
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.common.guards.route_throttle import throttled
from app.core.tenant_context import with_tenant
from app.modules.blood_bank_reports.service import blood_bank_reports_service as service
from app.modules.blood_bank_reports.dto.blood_bank_reports_dto import CHANGES, EXPORT_QUERY, FILTERS, KEY_FIELDS, QUERY
from app.modules.blood_bank_reports.entity.blood_bank_reports_registry_entity import catalog

READ = http.guard("tenant:blood_bank.report:read")
CATALOG = require_permission("tenant:blood_bank.report:read")


def _export_guard():
    """The export has its own limit (10 a minute), which replaces the global one."""
    limiter = throttled(10, 60)
    check = require_permission("tenant:blood_bank.report:export")

    def limited(request: Request, _=Depends(limiter)) -> User:
        return check(request, None)

    return with_tenant(limited)


EXPORT = _export_guard()


router = APIRouter(prefix="/api/v1/blood-bank/reports", tags=["tenant-blood-bank-reports"])


def _inputs(request: Request, key: str, fields: dict):
    """(paginate query, filters, path) once both DTOs have passed."""
    http.check({"key": key}, KEY_FIELDS)
    dto = http.check_query(request, fields, CHANGES)
    filters = {name: int(dto[name]) if name == "withinDays" else dto[name]
               for name in FILTERS if dto.get(name) is not None}
    query = {**parse_query(request), "filter": None, "searchBy": None}
    return query, filters, request.url.path


@router.get("/catalog")
def get_catalog(user: User = Depends(CATALOG)):
    return success(catalog(), "Report catalog retrieved successfully")


@router.get("/{key}/export")
def export_report(key: str, request: Request, user: User = Depends(EXPORT)):
    query, filters, path = _inputs(request, key, EXPORT_QUERY)
    result = service.export_csv(request.app.state.engine, context(request, user), key, query,
                                filters, path)
    return Response(result["csv"].encode(), headers={
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": f'attachment; filename="{result["fileName"]}"',
        "Cache-Control": "no-store",
        "X-Report-Truncated": "true" if result["truncated"] else "false"})


@router.get("/{key}")
def run_report(key: str, request: Request, user: User = Depends(READ)):
    query, filters, path = _inputs(request, key, QUERY)
    data, meta, links = service.run(request.app.state.engine, context(request, user), key, query,
                                    filters, path)
    return paginated(data, meta, links, "Report retrieved successfully")

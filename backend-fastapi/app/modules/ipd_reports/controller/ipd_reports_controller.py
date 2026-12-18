"""IPD reports controller: HTTP routes only."""

import re

from fastapi import APIRouter, Depends, Request

from app.common.guards.auth import User
from app.common.filters.errors import bad_request
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import success
from app.modules.ipd_reports.service import ipd_reports_service as service

READ = require_permission("tenant:ipd.reports:read")

router = APIRouter(prefix="/api/v1/ipd/reports", tags=["ipd"])


def _param(request: Request, key: str) -> str | None:
    """A query value used once; anything else is as if it were not sent."""
    values = request.query_params.getlist(key)
    return values[0] if len(values) == 1 else None


def _filters(request: Request) -> dict:
    found = {k: v if (v := _param(request, k)) and len(v) <= 40 else None for k in ("from", "to")}
    branch = _param(request, "branchId")
    found["branchId"] = branch if branch and re.fullmatch(r"[0-9a-fA-F-]{36}", branch) else None
    return found


def _report(name: str):
    def endpoint(request: Request, user: User = Depends(READ)):
        return success(service.report(request, user, name, _filters(request)), "Report retrieved")

    return endpoint


for _path in ("census", "mar", "visits", "financial", "mlc-register"):
    router.add_api_route(f"/{_path}", _report(_path), methods=["GET"])


@router.get("/readmissions")
def readmissions(request: Request, user: User = Depends(READ)):
    window = service.window_days(_param(request, "windowDays"))
    data = service.report(request, user, "readmissions", _filters(request), window)
    return success(data, "Report retrieved")


@router.get("/export")
def export(request: Request, user: User = Depends(READ)):
    table = _param(request, "table")
    if table not in service.EXPORTS:
        raise bad_request(f"Choose a table: {', '.join(service.EXPORTS)}")
    window = service.window_days(_param(request, "windowDays"))
    return success(service.export(request, user, table, _filters(request), window),
                   "Export ready")

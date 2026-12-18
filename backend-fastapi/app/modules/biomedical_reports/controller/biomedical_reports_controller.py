"""Biomedical dashboard and reports controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request

from app.core import biomedical as bme
from app.common.guards.auth import User
from app.core.dto import check
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import success
from app.core.tenant_context import with_tenant
from app.modules.biomedical_reports.service import biomedical_reports_service as service
from app.modules.biomedical_reports.dto.biomedical_reports_dto import CHANGES, QUERY

DASHBOARD = with_tenant(require_permission(*bme.VIEW_PERMISSIONS))
REPORT = with_tenant(require_permission(*bme.REPORT_VIEW_PERMISSIONS))

router = APIRouter(prefix="/api/v1/biomedical", tags=["biomedical"])


def _query(request: Request) -> dict:
    return check(bme.prepare(bme.query_dict(request), CHANGES), QUERY)


@router.get("/dashboard")
def dashboard(request: Request, user: User = Depends(DASHBOARD)):
    return success(service.dashboard(request, user, _query(request)), "Dashboard retrieved")


@router.get("/reports")
def reports(request: Request, user: User = Depends(REPORT)):
    return success(service.report(request, user, _query(request)), "Report retrieved")

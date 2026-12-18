"""Dashboard overview controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request

from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import success
from app.core.tenant_context import with_tenant
from app.modules.dashboard_overview.service import dashboard_overview_service as service

READ = with_tenant(require_permission("admin:tenant:read"))

router = APIRouter(prefix="/api/v1/dashboard", tags=["dashboard"])


@router.get("/overview")
def overview(request: Request, user: User = Depends(READ)):
    data = service.overview(request.app.state.engine, user)
    return success(data, "Dashboard overview retrieved successfully")

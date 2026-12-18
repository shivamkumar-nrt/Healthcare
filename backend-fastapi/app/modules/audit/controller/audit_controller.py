"""Audit controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request, Response

from app.core.dto import check
from app.common.guards.auth import User
from app.common.filters.errors import bad_request
from app.common.guards.permission_guard import require_permission
from app.core.nest_rules import query_object
from app.common.interceptors.response import success
from app.modules.audit.service import audit_service as service
from app.modules.audit.dto.audit_dto import QUERY

READ = require_permission("tenant:analytics.reports:operations", "tenant:dashboard:read")


def _tenant(user: User) -> User:
    if not user.tenant_id:
        raise bad_request("Authenticated user does not belong to a tenant.")
    return user


router = APIRouter(prefix="/api/v1/audit", tags=["audit"])


@router.get("/logs")
def list_logs(request: Request, user: User = Depends(READ)):
    query = check(query_object(request), QUERY)
    data = service.list_logs(request.app.state.engine, _tenant(user), query)
    return success(data, "Tenant audit logs retrieved successfully")


@router.get("/logs/export")
def export_logs(request: Request, user: User = Depends(READ)):
    query = check(query_object(request), QUERY)
    name, content = service.export_logs(request.app.state.engine, _tenant(user), query)
    return Response(content.encode(), headers={
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": f'attachment; filename="{name}"'})

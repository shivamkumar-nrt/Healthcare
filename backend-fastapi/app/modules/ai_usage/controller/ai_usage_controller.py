"""AI usage controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import check
from app.common.guards.permission_guard import require_permission
from app.core.jsnum import to_number
from app.core.query import query_object
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.ai_usage.service import ai_usage_service as service
from app.modules.ai_usage.dto.ai_usage_dto import CREATE_FIELDS, QUERY_FIELDS, RATES, UPDATE_FIELDS

TENANT = require_permission("tenant:ai_usage:read")
ADMIN_READ = require_permission("admin:ai_usage:read")
ADMIN_UPDATE = require_permission("admin:ai_usage:update")

router = APIRouter(prefix="/api/v1", tags=["ai-usage"])


def _query(request: Request) -> dict:
    values = query_object(request)
    for key in ("page", "limit"):
        if key in values:
            values[key] = to_number(values[key])
    return check(values, QUERY_FIELDS)


async def _body(request: Request):
    """@Type(() => Number) runs before validation."""
    body = await read_json(request)
    if isinstance(body, dict):
        body = {k: to_number(v) if k in RATES else v for k, v in body.items()}
    return body


@router.get("/ai-usage/summary")
def tenant_summary(request: Request, user: User = Depends(TENANT)):
    query = _query(request)
    data = service.summary(
        request.app.state.engine, query, service.require_tenant(user), True)
    return success(data, "AI usage summary retrieved successfully")


@router.get("/ai-usage/events")
def tenant_events(request: Request, user: User = Depends(TENANT)):
    query = _query(request)
    data = service.events(
        request.app.state.engine, query, service.require_tenant(user), True)
    return success(data, "AI usage events retrieved successfully")


@router.get("/admin/ai-usage/summary")
def admin_summary(request: Request, user: User = Depends(ADMIN_READ)):
    query = _query(request)
    service.assert_platform_admin(user)
    data = service.summary(request.app.state.engine, query, query.get("tenantId"), False)
    return success(data, "AI usage summary retrieved successfully")


@router.get("/admin/ai-usage/events")
def admin_events(request: Request, user: User = Depends(ADMIN_READ)):
    query = _query(request)
    service.assert_platform_admin(user)
    data = service.events(request.app.state.engine, query, query.get("tenantId"), False)
    return success(data, "AI usage events retrieved successfully")


@router.get("/admin/ai-usage/pricing")
def list_pricing(request: Request, user: User = Depends(ADMIN_READ)):
    service.assert_platform_admin(user)
    data = service.list_pricing(request.app.state.engine)
    return success(data, "AI model pricing retrieved successfully")


@router.post("/admin/ai-usage/pricing", status_code=201)
async def create_pricing(request: Request, user: User = Depends(ADMIN_UPDATE)):
    dto = check(await _body(request), CREATE_FIELDS)
    service.assert_platform_admin(user)
    data = await run_in_threadpool(service.create_pricing, request.app.state.engine, dto)
    return success(data, "AI model pricing saved successfully")


@router.patch("/admin/ai-usage/pricing/{pricing_id}")
async def update_pricing(pricing_id: str, request: Request,
                         user: User = Depends(ADMIN_UPDATE)):
    body = await _body(request)
    if isinstance(body, dict) and "isActive" in body:
        body["isActive"] = body["isActive"] is True or body["isActive"] == "true"
    dto = check(body, UPDATE_FIELDS)
    service.assert_platform_admin(user)
    data = await run_in_threadpool(
        service.update_pricing, request.app.state.engine, pricing_id, dto)
    return success(data, "AI model pricing updated successfully")

"""Tenants controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import check
from app.common.filters.errors import ApiError, bad_request
from app.common.guards.permission_guard import require_permission
from app.common.pipes.pagination import parse_query
from app.core.query import query_object
from app.common.interceptors.response import paginated, success
from app.common.guards.throttle import Throttle, tracker
from app.common.pipes.validation import read_json
from app.modules.tenants.service import tenants_service as service
from app.modules.tenants.dto.tenants_dto import (CREATE_FIELDS, ID_SCHEMA, OPTIONS_QUERY, SLUG_QUERY,
                                     UPDATE_FIELDS, coerce_number)


def _permission(action: str):
    guard = require_permission(f"admin:tenant:{action}")

    def dependency(user: User = Depends(guard)) -> User:
        if not user.tenant_id:
            raise bad_request("Authenticated user does not belong to a tenant.")
        return user

    return dependency


READ, CREATE = _permission("read"), _permission("create")
UPDATE, DELETE = _permission("update"), _permission("delete")


def _check_id(tenant_id: str) -> None:
    check({"id": tenant_id}, ID_SCHEMA)


def _slug_throttle(request: Request) -> None:
    """@Throttle: this public route allows 20 a minute, not the global 100."""
    limiter = getattr(request.app.state, "slug_throttle", None)
    if limiter is None:
        limiter = request.app.state.slug_throttle = Throttle(limit=20)
    wait = limiter.hit(tracker(request))
    if wait is None:
        return
    amount, unit = (max(1, wait), "second") if wait < 60 else (-(-wait // 60), "minute")
    plural = "" if amount == 1 else "s"
    raise ApiError(429, f"Too many attempts. Please wait {amount} {unit}{plural} and try again.",
                   {"Retry-After": str(wait)})


router = APIRouter(prefix="/api/v1/tenants", tags=["tenants"])


@router.get("/slug-availability", dependencies=[Depends(_slug_throttle)])
def slug_availability(request: Request):
    query = check(query_object(request), SLUG_QUERY)
    available = service.is_slug_available(request.app.state.engine, query["slug"])
    return success({"available": available}, "Slug availability checked successfully")


@router.post("/create", status_code=201)
async def create_tenant(request: Request, user: User = Depends(CREATE)):
    body = await read_json(request)
    if isinstance(body, dict) and "subscriptionDurationMonths" in body:
        body["subscriptionDurationMonths"] = coerce_number(body["subscriptionDurationMonths"])
    dto = check(body, CREATE_FIELDS)
    data = await run_in_threadpool(service.create_tenant, request, user, dto)
    return success(data, "Tenant created successfully")


@router.get("")
def list_tenants(request: Request, user: User = Depends(READ)):
    search = query_object(request).get("search")
    if search and len(search) > 100:
        raise bad_request("search must be at most 100 characters")
    query = parse_query(request)
    if isinstance(search, str) and search.strip():
        query["search"] = search.strip()
    rows, meta, links = service.list_tenants(request.app.state.engine, query)
    return paginated(rows, meta, links, "Tenants retrieved successfully")


@router.get("/options")
def options(request: Request, user: User = Depends(READ)):
    query = check(query_object(request), OPTIONS_QUERY)
    data = service.list_options(request.app.state.engine, query.get("search"))
    return success(data, "Tenant options retrieved successfully")


@router.get("/{tenant_id}")
def get_tenant(tenant_id: str, request: Request, user: User = Depends(READ)):
    _check_id(tenant_id)
    data = service.get_tenant(request.app.state.engine, tenant_id)
    return success(data, "Tenant retrieved successfully")


@router.put("/{tenant_id}")
async def update_tenant(tenant_id: str, request: Request, user: User = Depends(UPDATE)):
    dto = check(await read_json(request), UPDATE_FIELDS)
    _check_id(tenant_id)
    data = await run_in_threadpool(service.update_tenant, request, user, tenant_id, dto)
    return success(data, "Tenant updated successfully")


@router.delete("/{tenant_id}")
def delete_tenant(tenant_id: str, request: Request, user: User = Depends(DELETE)):
    _check_id(tenant_id)
    data = service.delete_tenant(request, user, tenant_id)
    return success(data, "Tenant deleted successfully")

"""Subscriptions controller: HTTP routes only. Logic lives in service.py and service_add_ons.py."""

from fastapi import APIRouter, Depends, Request
from fastapi.responses import Response
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import check
from app.common.guards.permission_guard import require_permission
from app.common.pipes.pagination import parse_query
from app.core.query import query_object
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.plans.dto.plans_dto import _whole
from app.modules.subscriptions.service import subscriptions_service as service
from app.modules.subscriptions.service import subscriptions_add_ons_service as add_ons
from app.modules.subscriptions.dto.subscriptions_dto import CREATE_FIELDS, TOGGLE_FIELDS, UPDATE_FIELDS

TENANT_READ = require_permission("admin:tenant:read")
TENANT_UPDATE = require_permission("admin:tenant:update")
ADD_ON_READ, ADD_ON_CREATE, ADD_ON_UPDATE, ADD_ON_DELETE = (
    require_permission(f"admin:add_on:{action}")
    for action in ("read", "create", "update", "delete"))

router = APIRouter(prefix="/api/v1/subscriptions", tags=["subscriptions"])


@router.get("")
def list_subscriptions(request: Request, user: User = Depends(TENANT_READ)):
    rows, meta, links = service.list_subscriptions(
        request.app.state.engine, user, parse_query(request))
    return paginated(rows, meta, links, "Subscriptions retrieved successfully")


@router.get("/add-ons/catalog")
def list_catalog(request: Request, user: User = Depends(ADD_ON_READ)):
    query = query_object(request)
    data = add_ons.list_catalog(
        request.app.state.engine, user, query.get("search"), query.get("status"))
    return success(data, "Subscription add-ons retrieved successfully")


@router.post("/add-ons/catalog", status_code=201)
async def create_catalog_item(request: Request, user: User = Depends(ADD_ON_CREATE)):
    dto = check(_whole(await read_json(request)), CREATE_FIELDS)
    data = await run_in_threadpool(add_ons.create_item, request.app.state.engine, user, dto)
    return success(data, "Subscription add-on created successfully")


@router.get("/add-ons/catalog/{item_id}")
def get_catalog_item(item_id: str, request: Request, user: User = Depends(ADD_ON_READ)):
    data = add_ons.get_item(request.app.state.engine, user, item_id)
    return success(data, "Subscription add-on retrieved successfully")


@router.patch("/add-ons/catalog/{item_id}")
async def update_catalog_item(item_id: str, request: Request, user: User = Depends(ADD_ON_UPDATE)):
    dto = check(_whole(await read_json(request)), UPDATE_FIELDS)
    data = await run_in_threadpool(
        add_ons.update_item, request.app.state.engine, user, item_id, dto)
    return success(data, "Subscription add-on updated successfully")


@router.delete("/add-ons/catalog/{item_id}")
def deactivate_catalog_item(item_id: str, request: Request, user: User = Depends(ADD_ON_DELETE)):
    data = add_ons.deactivate_item(request.app.state.engine, user, item_id)
    return success(data, "Subscription add-on deactivated successfully")


@router.get("/{subscription_id}/add-ons")
def list_add_ons(subscription_id: str, request: Request, user: User = Depends(ADD_ON_READ)):
    data = add_ons.list_for_subscription(request.app.state.engine, user, subscription_id)
    return success(data, "Subscription tenant add-ons retrieved successfully")


@router.patch("/{subscription_id}/add-ons/{slug}")
async def toggle_add_on(subscription_id: str, slug: str, request: Request,
                        user: User = Depends(ADD_ON_UPDATE)):
    dto = check(_whole(await read_json(request)), TOGGLE_FIELDS)
    data = await run_in_threadpool(
        add_ons.toggle, request.app.state.engine, user, subscription_id, slug, dto)
    return success(data, "Subscription tenant add-on updated successfully")


@router.get("/{subscription_id}")
def get_subscription(subscription_id: str, request: Request, user: User = Depends(TENANT_READ)):
    data = service.get_subscription(request.app.state.engine, user, subscription_id)
    return success(data, "Subscription retrieved successfully")


@router.patch("/{subscription_id}/cancel")
def cancel_subscription(subscription_id: str, request: Request,
                        user: User = Depends(TENANT_UPDATE)):
    data = service.cancel_subscription(request.app.state.engine, user, subscription_id)
    return success(data, "Subscription cancelled successfully")


@router.get("/{subscription_id}/invoices")
def list_invoices(subscription_id: str, request: Request, user: User = Depends(TENANT_READ)):
    data = service.list_invoices(request.app.state.engine, user, subscription_id)
    return success(data, "Subscription invoices retrieved successfully")


@router.get("/{subscription_id}/invoices/{invoice_id}/pdf")
def download_invoice(subscription_id: str, invoice_id: str, request: Request,
                     user: User = Depends(TENANT_READ)):
    filename, content = service.invoice_pdf(
        request.app.state.engine, user, subscription_id, invoice_id)
    return Response(content, media_type="application/pdf",
                    headers={"Content-Disposition": f'attachment; filename="{filename}"'})

"""TenantPharmacyController: purchase orders, receiving, and reorder suggestions routes."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.common.pipes.pagination import parse_query
from app.core.pharmacy_common import param_id
from app.core.pharmacy_http import choice, ok, query_dto, read_body
from app.core.pharmacy_orders import PURCHASE_SLUG
from app.core.pharmacy_stock import write_tx
from app.common.interceptors.response import paginated
from app.modules.pharmacy_orders_purchase.service import pharmacy_orders_purchase_service as service
from app.modules.pharmacy_orders_purchase.service import pharmacy_orders_purchase_receiving_service as receiving
from app.modules.pharmacy_orders_purchase.service import pharmacy_orders_purchase_reorder_service as reorder
from app.modules.pharmacy_orders_purchase.dto.pharmacy_orders_purchase_dto import DIRECT, DRAFT, ORDER, RECEIVE, REORDER
from app.modules.pharmacy_orders_purchase.entity.pharmacy_orders_purchase_entity import STATUSES

PURCHASE = require_permission(PURCHASE_SLUG)

router = APIRouter(prefix="/api/v1/pharmacy", tags=["tenant-pharmacy"])


@router.get("/reorder-suggestions")
def reorder_suggestions(request: Request, user: User = Depends(PURCHASE)):
    query = query_dto(request, user, REORDER, number="windowDays leadTimeDays coverDays",
                      boolean="groupBySupplier")
    with request.app.state.engine.begin() as conn:
        data = reorder.suggestions(conn, user.tenant_id, query)
    return ok(data, "Reorder suggestions generated successfully")


@router.post("/purchase-orders/from-suggestions", status_code=201)
async def from_suggestions(request: Request, user: User = Depends(PURCHASE)):
    dto = await read_body(request, DRAFT, number="windowDays leadTimeDays coverDays")
    data = await run_in_threadpool(
        service.draft_from_suggestions, request.app.state.engine, user, dto)
    return ok(data, "Draft purchase orders created")


@router.post("/receipts/direct", status_code=201)
async def direct_receipt(request: Request, user: User = Depends(PURCHASE)):
    dto = await read_body(request, DIRECT, {"items": {"number": "qty freeQty"}})

    def work():
        with write_tx(request.app.state.engine) as conn:
            return receiving.receive_direct(conn, request, user, dto)

    return ok(await run_in_threadpool(work), "Stock received successfully")


@router.get("/purchase-orders")
def list_orders(request: Request, user: User = Depends(PURCHASE)):
    query_dto(request, user)
    with request.app.state.engine.connect() as conn:
        rows, meta, links = service.page(conn, user.tenant_id, parse_query(request))
    return paginated(rows, meta, links, "Purchase orders retrieved successfully")


@router.get("/purchase-orders/export")
def export_orders(request: Request, user: User = Depends(PURCHASE)):
    query_dto(request, user)
    with request.app.state.engine.connect() as conn:
        data = service.export(conn, user.tenant_id, parse_query(request))
    return ok(data, "Purchase orders exported successfully")


@router.get("/purchase-orders/{order_id}")
def get_order(order_id: str, request: Request, user: User = Depends(PURCHASE)):
    query_dto(request, user)
    param_id(order_id)
    with request.app.state.engine.connect() as conn:
        data = service.one(conn, user.tenant_id, order_id)
    return ok(data, "Purchase order retrieved successfully")


@router.post("/purchase-orders", status_code=201)
async def create_order(request: Request, user: User = Depends(PURCHASE)):
    dto = await read_body(request, ORDER)
    data = await run_in_threadpool(service.create, request.app.state.engine, user, dto)
    return ok(data, "Purchase order created successfully")


@router.put("/purchase-orders/{order_id}")
async def update_order(order_id: str, request: Request, user: User = Depends(PURCHASE)):
    dto = await read_body(request, ORDER)
    param_id(order_id)

    def work():
        with request.app.state.engine.begin() as conn:
            return service.change(conn, user.tenant_id, order_id, dto)

    return ok(await run_in_threadpool(work), "Purchase order updated successfully")


@router.patch("/purchase-orders/{order_id}/status")
async def update_status(order_id: str, request: Request, user: User = Depends(PURCHASE)):
    dto = await read_body(request, {"status": choice("status", STATUSES)})
    param_id(order_id)
    data = await run_in_threadpool(
        service.change_status, request.app.state.engine, user, order_id, dto["status"])
    return ok(data, "Purchase order status updated successfully")


@router.post("/purchase-orders/{order_id}/receive", status_code=201)
async def receive_order(order_id: str, request: Request, user: User = Depends(PURCHASE)):
    dto = await read_body(request, RECEIVE)
    param_id(order_id)
    data = await run_in_threadpool(
        receiving.receive_order, request.app.state.engine, request, user, order_id, dto)
    return ok(data, "Purchase order received successfully")

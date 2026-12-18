"""TenantPharmacyController: transfers, the stock ledger and balances, adjustments, medicine export."""

from fastapi import APIRouter, Depends, Request, Response
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.common.filters.errors import bad_request
from app.common.guards.permission_guard import require_permission
from app.common.pipes.pagination import parse_query
from app.core.pharmacy_common import (
    may_see_costs,
    param_id,
    pipe_uuid,
    redact,
    scoped_query,
    with_costs,
)
from app.core.pharmacy_http import (
    ok,
    query_dto,
    read_body,
)
from app.core.pharmacy_orders import STOCK_SLUG
from app.core.pharmacy_stock import sync_derived_statuses, write_tx
from app.common.interceptors.response import paginated
from app.modules.pharmacy_orders_stock.service import pharmacy_orders_stock_ledger_service as ledger
from app.modules.pharmacy_orders_stock.service import pharmacy_orders_stock_transfers_service as transfers
from app.modules.pharmacy_orders_stock.dto.pharmacy_orders_stock_dto import (
    ADJUSTMENT,
    BALANCES,
    CANCEL,
    IN_TRANSIT,
    RECEIVE,
    TRANSFER,
)
from app.modules.pharmacy_orders_stock.entity.pharmacy_orders_stock_entity import LEDGER_COSTS

STOCK = require_permission(STOCK_SLUG)
ADJUST = require_permission(STOCK_SLUG, "tenant:pharmacy.dispensing:issue")
EXPORT = require_permission(STOCK_SLUG, "tenant:pharmacy.inventory:expiry")

router = APIRouter(prefix="/api/v1/pharmacy", tags=["tenant-pharmacy"])


def _read(request: Request):
    return request.app.state.engine.connect()


@router.get("/transfers/in-transit")
def in_transit(request: Request, user: User = Depends(STOCK)):
    query = query_dto(request, user, IN_TRANSIT)
    with _read(request) as conn:
        data = with_costs(conn, user, transfers.in_transit(conn, user.tenant_id, query))
    return ok(data, "In-transit transfers retrieved")


@router.post("/transfers/{transfer_id}/receive", status_code=201)
async def receive(transfer_id: str, request: Request, user: User = Depends(STOCK)):
    dto = await read_body(request, RECEIVE, number="receivedQty")
    pipe_uuid(transfer_id)
    data = await run_in_threadpool(
        transfers.receive, request.app.state.engine, request, user, transfer_id, dto)
    return ok(data, "Transfer received")


@router.post("/transfers/{transfer_id}/cancel", status_code=201)
async def cancel(transfer_id: str, request: Request, user: User = Depends(STOCK)):
    dto = await read_body(request, CANCEL)
    pipe_uuid(transfer_id)
    data = await run_in_threadpool(
        transfers.cancel, request.app.state.engine, request, user, transfer_id, dto["reason"])
    return ok(data, "Transfer called back")


@router.get("/transfers/{transfer_id}/challan")
def challan(transfer_id: str, request: Request, user: User = Depends(STOCK)):
    query_dto(request, user)
    pipe_uuid(transfer_id)
    with _read(request) as conn:
        content, name = transfers.challan(conn, user, transfer_id)
    return Response(content, media_type="application/pdf",
                    headers={"Content-Disposition": f'inline; filename="{name}"'})


@router.post("/pharmacies/transfers", status_code=201)
async def transfer(request: Request, user: User = Depends(require_permission(
        "tenant:pharmacy:multi-location"))):
    dto = await read_body(request, TRANSFER, number="quantity")
    data = await run_in_threadpool(transfers.dispatch, request.app.state.engine, user, dto)
    return ok(data, "Stock transferred successfully")


@router.get("/medicines/{medicine_id}/stock-transactions")
def medicine_transactions(medicine_id: str, request: Request, user: User = Depends(STOCK)):
    query_dto(request, user)
    param_id(medicine_id)
    with _read(request) as conn:
        ledger.medicine_or_404(conn, user.tenant_id, medicine_id)
        rows, meta, links = ledger.page(conn, user.tenant_id, parse_query(request), medicine_id)
        data = [ledger.response(r) for r in rows]
        if not may_see_costs(conn, user):
            data = redact(data, LEDGER_COSTS)
    return paginated(data, meta, links, "Medicine stock transactions retrieved successfully")


@router.get("/stock-transactions")
def transactions(request: Request, user: User = Depends(STOCK)):
    query_dto(request, user)
    with _read(request) as conn:
        data, meta, links = ledger.tenant_page(conn, user.tenant_id, parse_query(request))
        if not may_see_costs(conn, user):
            data = redact(data, LEDGER_COSTS)
    return paginated(data, meta, links, "Stock transactions retrieved successfully")


@router.get("/stock-balances")
def balances(request: Request, user: User = Depends(STOCK)):
    query = query_dto(request, user, BALANCES)
    with _read(request) as conn:
        data = with_costs(conn, user, ledger.balances(conn, user.tenant_id, query))
    return ok(data, "Stock balances retrieved successfully")


@router.get("/stock-transactions/export")
def export_transactions(request: Request, user: User = Depends(STOCK)):
    query_dto(request, user)
    with _read(request) as conn:
        data = ledger.export(conn, user.tenant_id, parse_query(request),
                             may_see_costs(conn, user))
    return ok(data, "Stock transactions exported successfully")


@router.post("/medicines/{medicine_id}/stock-adjustments", status_code=201)
async def adjust(medicine_id: str, request: Request, user: User = Depends(ADJUST)):
    dto = await read_body(request, ADJUSTMENT)
    param_id(medicine_id)
    if dto["type"] == "Adjustment":
        raise bad_request("A stock adjustment needs approval: raise it as an adjustment request.")

    def work():
        with write_tx(request.app.state.engine) as conn:
            return ledger.adjust(conn, user, medicine_id, dto)

    return ok(await run_in_threadpool(work), "Stock adjusted successfully")


def export_medicines(request: Request, user: User = Depends(EXPORT)):
    """GET /medicines/export, registered by pharmacy_core_medicines ahead of /medicines/{id}."""
    engine = request.app.state.engine
    with engine.connect() as conn:
        raw = scoped_query(conn, user, request)
    warehouse = pipe_uuid(raw.get("warehouseId"), optional=True)
    pharmacy = pipe_uuid(raw.get("pharmacyId"), optional=True)
    sync_derived_statuses(engine, user.tenant_id)
    with engine.begin() as conn:
        data = ledger.medicine_export(conn, user.tenant_id, parse_query(request), raw, warehouse,
                                      pharmacy, may_see_costs(conn, user))
    return ok(data, "Medicines exported successfully")

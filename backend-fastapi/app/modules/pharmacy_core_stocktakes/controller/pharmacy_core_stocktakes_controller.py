"""TenantPharmacyController: the `stock-takes` routes."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import check
from app.common.guards.permission_guard import require_permission
from app.core.pharmacy_common import body_of, param_id, with_costs
from app.core.pharmacy_http import query_dto
from app.core.pharmacy_values import convert
from app.common.interceptors.response import success
from app.modules.pharmacy_core_stocktakes.service import pharmacy_core_stocktakes_service as service
from app.modules.pharmacy_core_stocktakes.dto.pharmacy_core_stocktakes_dto import CANCEL, COUNTS, QUERY, START

STOCK = require_permission("tenant:pharmacy.inventory:stock")

router = APIRouter(prefix="/api/v1/pharmacy", tags=["tenant-pharmacy"])


def _tx(request: Request):
    return request.app.state.engine.begin()


async def _write(request: Request, user: User, fields: dict, act, path_id: str | None = None):
    """Runs `act` and hides the cost figures from callers without costs:read."""
    body = await body_of(request)
    if isinstance(body.get("lines"), list):
        body = {**body, "lines": [convert(x, number="countedQty") if isinstance(x, dict) else x
                                  for x in body["lines"]]}

    def run():
        check(body, fields)
        if path_id is not None:
            param_id(path_id)
        with _tx(request) as conn:
            return with_costs(conn, user, act(conn, body))
    return await run_in_threadpool(run)


@router.get("/stock-takes")
def list_takes(request: Request, user: User = Depends(STOCK)):
    query = query_dto(request, user, QUERY)
    with _tx(request) as conn:
        data = with_costs(conn, user, service.list_takes(conn, user.tenant_id, query))
    return success(data, "Stock takes retrieved successfully")


@router.get("/stock-takes/{take_id}")
def get_take(take_id: str, request: Request, user: User = Depends(STOCK)):
    query_dto(request, user)
    param_id(take_id)
    with _tx(request) as conn:
        data = with_costs(conn, user, service.get_take(conn, user.tenant_id, take_id))
    return success(data, "Stock take retrieved successfully")


@router.post("/stock-takes", status_code=201)
async def start(request: Request, user: User = Depends(STOCK)):
    data = await _write(request, user, START, lambda c, body: service.start(c, user, body))
    return success(data, "Stock take started")


@router.put("/stock-takes/{take_id}/counts")
async def record_counts(take_id: str, request: Request, user: User = Depends(STOCK)):
    data = await _write(request, user, COUNTS,
                        lambda c, body: service.record_counts(c, user, take_id, body), take_id)
    return success(data, "Counts recorded")


@router.post("/stock-takes/{take_id}/approve", status_code=201)
def approve(take_id: str, request: Request, user: User = Depends(STOCK)):
    param_id(take_id)
    with _tx(request) as conn:
        data = with_costs(conn, user, service.approve(conn, request, user, take_id))
    return success(data, "Stock take approved and posted")


@router.post("/stock-takes/{take_id}/cancel", status_code=201)
async def cancel(take_id: str, request: Request, user: User = Depends(STOCK)):
    data = await _write(
        request, user, CANCEL,
        lambda c, body: service.cancel(c, request, user, take_id, body.get("reason")), take_id)
    return success(data, "Stock take cancelled")

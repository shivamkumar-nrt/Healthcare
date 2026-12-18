"""Write-offs and stock-adjustment-requests controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import check
from app.common.guards.permission_guard import require_permission
from app.core.pharmacy_common import body_of, param_id, with_costs
from app.core.pharmacy_http import query_dto
from app.core.pharmacy_values import convert
from app.common.interceptors.response import success
from app.modules.pharmacy_core_writeoffs.service import pharmacy_core_writeoffs_service as service
from app.modules.pharmacy_core_writeoffs.dto.pharmacy_core_writeoffs_dto import (
    ADJUSTMENT,
    ADJUSTMENT_QUERY,
    DECIDE,
    WRITE_OFF,
    WRITE_OFF_QUERY,
)

STOCK = require_permission("tenant:pharmacy.inventory:stock")
EXPIRY = require_permission("tenant:pharmacy.inventory:expiry")
ADJUST = require_permission("tenant:pharmacy.inventory:stock", "tenant:pharmacy.dispensing:issue")
LOSSES = require_permission("tenant:pharmacy.inventory:expiry", "tenant:pharmacy.inventory:stock")

router = APIRouter(prefix="/api/v1/pharmacy", tags=["tenant-pharmacy"])


def _tx(request: Request):
    return request.app.state.engine.begin()


async def _write(request: Request, fields: dict, act, path_id: str | None = None):
    body = convert(await body_of(request), number="quantity")

    def run():
        check(body, fields)
        if path_id is not None:
            param_id(path_id)
        with _tx(request) as conn:
            return act(conn, body)
    return await run_in_threadpool(run)


@router.get("/stock-adjustment-requests")
def list_adjustments(request: Request, user: User = Depends(ADJUST)):
    query = query_dto(request, user, ADJUSTMENT_QUERY)
    with _tx(request) as conn:
        data = service.list_adjustments(conn, user.tenant_id, query)
    return success(data, "Stock adjustment requests retrieved successfully")


@router.post("/stock-adjustment-requests", status_code=201)
async def request_adjustment(request: Request, user: User = Depends(ADJUST)):
    data = await _write(request, ADJUSTMENT,
                        lambda c, body: service.request_adjustment(c, request, user, body))
    return success(data, "Stock adjusted" if data["status"] == "Approved"
                   else "Stock adjustment sent for approval")


@router.post("/stock-adjustment-requests/{request_id}/decide", status_code=201)
async def decide_adjustment(request_id: str, request: Request, user: User = Depends(STOCK)):
    data = await _write(
        request, DECIDE,
        lambda c, body: service.decide_adjustment(c, request, user, request_id, body), request_id)
    return success(data, "Stock adjustment decision recorded")


@router.get("/write-offs/approval-rule")
def approval_rule(request: Request, user: User = Depends(LOSSES)):
    query_dto(request, user)
    with _tx(request) as conn:
        data = service.approval_rule(conn, request, user)
    return success(data, "Write-off approval rule retrieved")


@router.get("/write-offs")
def list_write_offs(request: Request, user: User = Depends(LOSSES)):
    query = query_dto(request, user, WRITE_OFF_QUERY)
    with _tx(request) as conn:
        data = with_costs(conn, user, service.list_write_offs(conn, user.tenant_id, query))
    return success(data, "Write-offs retrieved successfully")


@router.post("/write-offs", status_code=201)
async def request_write_off(request: Request, user: User = Depends(EXPIRY)):
    def act(conn, body):
        return with_costs(conn, user, service.request_write_off(conn, request, user, body))

    data = await _write(request, WRITE_OFF, act)
    return success(data, "Write-off requested")


@router.post("/write-offs/{write_off_id}/decide", status_code=201)
async def decide_write_off(write_off_id: str, request: Request, user: User = Depends(STOCK)):
    def act(conn, body):
        return with_costs(conn, user, service.decide_write_off(conn, request, user, write_off_id,
                                                               body))

    data = await _write(request, DECIDE, act, write_off_id)
    return success(data, "Write-off decision recorded")

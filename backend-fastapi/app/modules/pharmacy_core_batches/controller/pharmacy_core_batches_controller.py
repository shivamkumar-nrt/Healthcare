"""TenantPharmacyController: batches, insights, FEFO preview and the picking sheet (routes only)."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import Field, check, uuid_value
from app.common.guards.permission_guard import require_permission
from app.core.jsnum import to_number
from app.core.pharmacy_common import body_of, dto_query, param_id, scoped_query, with_costs
from app.core.pharmacy_stock import write_tx
from app.common.interceptors.response import success
from app.modules.pharmacy_core_batches.service import pharmacy_core_batches_service as service
from app.modules.pharmacy_core_batches.dto.pharmacy_core_batches_dto import (CREATE, FEFO, INSIGHT, LIST_QUERY, PICKING,
                                                   REGISTER_FLAGS, REGISTER_NUMBERS,
                                                   REGISTER_QUERY, UPDATE)
from app.modules.pharmacy_core_batches.entity.pharmacy_core_batches_entity import PERMISSION_PREFIX

_P = PERMISSION_PREFIX
REGISTER = require_permission(f"{_P}.inventory:expiry", f"{_P}.inventory:stock")
ITEM = require_permission(
    f"{_P}.inventory:stock", f"{_P}.inventory:expiry", f"{_P}.dispensing:issue",
    f"{_P}.inventory:purchase", f"{_P}:multi-location")
COUNTER = require_permission(f"{_P}.dispensing:issue", f"{_P}.inventory:stock")
PURCHASE = require_permission(f"{_P}.inventory:purchase", f"{_P}.inventory:stock")
STOCK = require_permission(f"{_P}.inventory:stock")
EXPIRY = require_permission(f"{_P}.inventory:expiry")

router = APIRouter(prefix="/api/v1/pharmacy", tags=["tenant-pharmacy"])


def _scope(request, user, takes_branch: bool = False) -> dict:
    with request.app.state.engine.connect() as conn:
        return scoped_query(conn, user, request, takes_branch=takes_branch)


@router.get("/batches")
def register(request: Request, user: User = Depends(REGISTER)):
    raw = _scope(request, user, takes_branch=True)
    for key in REGISTER_FLAGS:
        if key in raw:
            raw[key] = raw[key] == "true"
    query = dto_query(raw, REGISTER_QUERY, numbers=REGISTER_NUMBERS)
    with request.app.state.engine.connect() as conn:
        data = with_costs(conn, user, service.register(conn, user.tenant_id, query))
    return success(data, "Batch register retrieved successfully")


@router.get("/picking-sheet")
def picking_sheet(request: Request, user: User = Depends(EXPIRY)):
    query = dto_query(_scope(request, user, takes_branch=True), PICKING, numbers=("withinDays",))
    with request.app.state.engine.connect() as conn:
        data = with_costs(conn, user, service.picking_sheet(conn, user.tenant_id, query))
    return success(data, "Picking sheet built successfully")


@router.get("/medicines/{medicine_id}/sale-insight")
def sale_insight(medicine_id: str, request: Request, user: User = Depends(COUNTER)):
    query = dto_query(_scope(request, user), INSIGHT)
    param_id(medicine_id)
    with request.app.state.engine.connect() as conn:
        data = service.sale_insight(conn, user.tenant_id, medicine_id, query.get("patientId"))
        data = with_costs(conn, user, data, ("lastPurchase",))
    return success(data, "Sale insight retrieved")


@router.get("/medicines/{medicine_id}/purchase-insight")
def purchase_insight(medicine_id: str, request: Request, user: User = Depends(PURCHASE)):
    _scope(request, user)
    param_id(medicine_id)
    with request.app.state.engine.connect() as conn:
        data = service.purchase_insight(conn, user.tenant_id, medicine_id)
        data = with_costs(conn, user, data, ("billRate", "unitPrice", "rateChangePercent"))
    return success(data, "Purchase insight retrieved")


@router.get("/medicines/{medicine_id}/batches")
def list_batches(medicine_id: str, request: Request, user: User = Depends(ITEM)):
    raw = _scope(request, user)
    if "sellableOnly" in raw:
        raw["sellableOnly"] = bool(raw["sellableOnly"])
    query = dto_query(raw, LIST_QUERY)
    param_id(medicine_id)
    with request.app.state.engine.connect() as conn:
        data = service.list_batches(conn, user.tenant_id, medicine_id, query)
        data = with_costs(conn, user, data)
    return success(data, "Batches retrieved successfully")


@router.get("/medicines/{medicine_id}/fefo-preview")
def fefo_preview(medicine_id: str, request: Request, user: User = Depends(COUNTER)):
    query = dto_query(_scope(request, user), FEFO, numbers=("qty",))
    param_id(medicine_id)
    with request.app.state.engine.connect() as conn:
        data = service.fefo_preview(conn, user.tenant_id, medicine_id, query)
    return success(data, "FEFO allocation preview generated")


def _write(request, action, message):
    with write_tx(request.app.state.engine) as conn:
        data = action(conn)
    return success(data, message)


@router.post("/medicines/{medicine_id}/batches", status_code=201)
async def create_batch(medicine_id: str, request: Request, user: User = Depends(STOCK)):
    body = await body_of(request)
    if body.get("openingQty") is not None:
        body["openingQty"] = to_number(body["openingQty"])

    def run():
        check(body, CREATE)
        param_id(medicine_id)
        return _write(request, lambda c: service.create_batch(c, user, medicine_id, body),
                      "Batch created successfully")
    return await run_in_threadpool(run)


@router.put("/medicines/{medicine_id}/batches/{batch_id}")
async def update_batch(medicine_id: str, batch_id: str, request: Request,
                       user: User = Depends(STOCK)):
    body = await body_of(request)

    def run():
        check(body, UPDATE)
        check({"id": medicine_id, "batchId": batch_id},
              {"id": Field(*uuid_value("id")), "batchId": Field(*uuid_value("batchId"))})
        return _write(
            request,
            lambda c: service.update_batch(c, request, user, medicine_id, batch_id, body),
            "Batch updated successfully")
    return await run_in_threadpool(run)

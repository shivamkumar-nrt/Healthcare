"""TenantPharmacyShippingController."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import dto
from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.core.nest_rules import params_dto
from app.core.pharmacy_core2 import PREFIX, allow
from app.core.pharmacy_http import ok, query_dto, read_body
from app.core.pharmacy_values import convert
from app.common.pipes.validation import read_json
from app.modules.pharmacy_shipping.service import pharmacy_shipping_service as service
from app.modules.pharmacy_shipping.dto.pharmacy_shipping_dto import (
    COURIER, COURIER_PATCH, COURIER_QUERY, MOVE, SHIP, SHIPMENT_QUERY)

COURIER_READ = allow("dispensing:issue", "inventory:stock")
COURIER_WRITE = require_permission("tenant:pharmacy.inventory:stock",
                                   "tenant:pharmacy:multi-location")
ISSUE = allow("dispensing:issue")

router = APIRouter(prefix=PREFIX, tags=["tenant-pharmacy"])


def _truthy(query: dict, *keys: str) -> None:
    """@Transform(toBoolean)."""
    for key in keys:
        if key in query:
            query[key] = query[key] in ("true", "1")


async def _courier_body(request: Request, fields: dict) -> dict:
    body = await read_json(request)
    if isinstance(body, dict):
        body = {k: v.strip() if isinstance(v, str)
                and k in ("name", "code", "trackingUrlTemplate", "contactPhone") else v
                for k, v in body.items()}
    return dto.check(body, fields)


@router.get("/couriers")
def list_couriers(request: Request, user: User = Depends(COURIER_READ)):
    query = service.courier_query(request, user)
    _truthy(query, "includeInactive")
    dto.check(query, COURIER_QUERY)
    return ok(service.couriers_for(request, user, query), "Couriers retrieved")


@router.post("/couriers", status_code=201)
async def create_courier(request: Request,
                         user: User = Depends(COURIER_WRITE)):
    body = await _courier_body(request, COURIER)
    data = await run_in_threadpool(service.create_courier_tx, request, user, body)
    return ok(data, "Courier added")


@router.patch("/couriers/{row_id}")
async def update_courier(row_id: str, request: Request, user: User = Depends(COURIER_WRITE)):
    body = await _courier_body(request, COURIER_PATCH)
    params_dto(id=row_id)
    data = await run_in_threadpool(service.update_courier_tx, request, user, row_id, body)
    return ok(data, "Courier updated")


@router.delete("/couriers/{row_id}")
def delete_courier(row_id: str, request: Request, user: User = Depends(COURIER_WRITE)):
    params_dto(id=row_id)
    return ok(service.delete_courier_tx(request, user, row_id), "Courier removed")


@router.get("/shipments")
def list_shipments(request: Request, user: User = Depends(ISSUE)):
    query = service.shipment_query(request, user)
    _truthy(query, "active", "overdue")
    dto.check(query, SHIPMENT_QUERY)
    return ok(service.shipments_for(request, user, query), "Shipments retrieved")


@router.post("/deliveries/{row_id}/ship", status_code=201)
async def ship(row_id: str, request: Request, user: User = Depends(ISSUE)):
    body = await read_json(request)
    if isinstance(body, dict) and isinstance(body.get("awbNumber"), str):
        body["awbNumber"] = body["awbNumber"].strip()
    body = dto.check(convert(body, number="packageWeightGrams packageCount shippingCharge"),
                     SHIP)
    params_dto(id=row_id)
    data = await run_in_threadpool(service.ship_and_announce, request, user, row_id, body)
    return ok(data, "Shipment booked")


@router.patch("/deliveries/{row_id}/shipment-status")
async def move(row_id: str, request: Request, user: User = Depends(ISSUE)):
    body = await read_body(request, MOVE)
    params_dto(id=row_id)
    data = await run_in_threadpool(service.move_and_announce, request, user, row_id, body)
    return ok(data, "Shipment updated")


@router.get("/deliveries/{row_id}/tracking-link")
def tracking_link(row_id: str, request: Request, user: User = Depends(ISSUE)):
    query_dto(request, user)
    params_dto(id=row_id)
    return ok(service.tracking_link_for(request, user, row_id), "Tracking link built")

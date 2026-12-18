"""TenantPharmacyOperationsController."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import dto
from app.common.guards.auth import User
from app.core.nest_rules import params_dto
from app.core.pharmacy_common import may_see_costs, redact
from app.core.pharmacy_core2 import PREFIX, allow, read, write
from app.core.pharmacy_http import ok, query_dto, read_body
from app.core.pharmacy_scope import scoped_query
from app.modules.pharmacy_operations.service import pharmacy_operations_service as service
from app.modules.pharmacy_operations.dto.pharmacy_operations_dto import (
    CANCEL,
    COMPLETE,
    DELIVERY,
    DELIVERY_QUERY,
    MOVE,
    PREVIEW_QUERY,
    REPLACEMENT,
    REPLACEMENT_QUERY,
    RULE,
    RULE_CASTS,
    RULE_QUERY,
    TERMS_QUERY,
)

SWAPS = allow("dispensing:issue", "inventory:purchase")
ISSUE = allow("dispensing:issue")
RULES_READ = allow("inventory:stock", "inventory:purchase")
PURCHASE = allow("inventory:purchase")
PREVIEW = allow("inventory:stock", "dispensing:issue", "inventory:purchase")


router = APIRouter(prefix=PREFIX, tags=["tenant-pharmacy"])


def _costed(request: Request, user: User, data, extra=("goodsValue",)):
    with request.app.state.engine.connect() as conn:
        return data if may_see_costs(conn, user) else redact(data, extra)


@router.get("/replacements")
def list_replacements(request: Request, user: User = Depends(SWAPS)):
    query = query_dto(request, user, REPLACEMENT_QUERY)
    data = read(request, lambda c: service.list_replacements(c, user.tenant_id, query))
    return ok(_costed(request, user, data), "Replacements retrieved")


@router.get("/replacements/{row_id}")
def get_replacement(row_id: str, request: Request, user: User = Depends(SWAPS)):
    query_dto(request, user)
    params_dto(id=row_id)

    def work(conn):
        service.assert_replacement_access(conn, user, row_id)
        return service.get_replacement(conn, user.tenant_id, row_id)

    return ok(_costed(request, user, read(request, work)), "Replacement retrieved")


@router.post("/replacements", status_code=201)
async def create_replacement(request: Request, user: User = Depends(SWAPS)):
    body = await read_body(request, REPLACEMENT, number="quantity")
    data = await run_in_threadpool(write, request,
                                   lambda c: service.create_replacement(c, user, body))
    return ok(await run_in_threadpool(_costed, request, user, data), "Replacement raised")


@router.post("/replacements/{row_id}/complete", status_code=201)
async def complete_replacement(row_id: str, request: Request, user: User = Depends(SWAPS)):
    body = await read_body(request, COMPLETE)
    params_dto(id=row_id)

    def work(conn):
        service.assert_replacement_access(conn, user, row_id)
        return service.complete_replacement(conn, user, row_id, body)

    data = await run_in_threadpool(write, request, work)
    return ok(await run_in_threadpool(_costed, request, user, data), "Replacement completed")


@router.post("/replacements/{row_id}/cancel", status_code=201)
async def cancel_replacement(row_id: str, request: Request, user: User = Depends(SWAPS)):
    body = await read_body(request, CANCEL)
    params_dto(id=row_id)

    def work(conn):
        service.assert_replacement_access(conn, user, row_id)
        return service.cancel_replacement(conn, user.tenant_id, row_id, body["reason"])

    data = await run_in_threadpool(write, request, work)
    return ok(await run_in_threadpool(_costed, request, user, data), "Replacement cancelled")


@router.get("/deliveries")
def list_deliveries(request: Request, user: User = Depends(ISSUE)):
    query = query_dto(request, user, DELIVERY_QUERY)
    return ok(read(request, lambda c: service.list_deliveries(c, user.tenant_id, query)),
              "Deliveries retrieved")


@router.post("/deliveries", status_code=201)
async def create_delivery(request: Request, user: User = Depends(ISSUE)):
    body = await read_body(request, DELIVERY, number="deliveryCharge codAmount")
    data = await run_in_threadpool(write, request,
                                   lambda c: service.create_delivery(c, user, body))
    return ok(data, "Delivery booked")


@router.patch("/deliveries/{row_id}/status")
async def move_delivery(row_id: str, request: Request, user: User = Depends(ISSUE)):
    body = await read_body(request, MOVE, boolean="codCollected")
    params_dto(id=row_id)
    data = await run_in_threadpool(write, request,
                                   lambda c: service.move_delivery(c, user, row_id, body))
    return ok(data, "Delivery updated")


@router.get("/rate-rules")
def list_rules(request: Request, user: User = Depends(RULES_READ)):
    query = query_dto(request, user, RULE_QUERY, boolean="includeInactive")
    return ok(read(request, lambda c: service.list_rules(c, user.tenant_id, query)),
              "Rate rules retrieved")


@router.post("/rate-rules", status_code=201)
async def create_rule(request: Request, user: User = Depends(PURCHASE)):
    body = await read_body(request, RULE, **RULE_CASTS)
    data = await run_in_threadpool(write, request, lambda c: service.create_rule(c, user, body))
    return ok(data, "Rule created")


@router.patch("/rate-rules/{row_id}")
async def update_rule(row_id: str, request: Request, user: User = Depends(PURCHASE)):
    body = await read_body(request, RULE, **RULE_CASTS)
    params_dto(id=row_id)
    data = await run_in_threadpool(write, request, lambda c: service.update_rule(
        c, user.tenant_id, row_id, body))
    return ok(data, "Rule updated")


@router.delete("/rate-rules/{row_id}")
def delete_rule(row_id: str, request: Request, user: User = Depends(PURCHASE)):
    params_dto(id=row_id)
    return ok(write(request, lambda c: service.delete_rule(c, user.tenant_id, row_id)),
              "Rule removed")


@router.get("/rate-rules/purchase-terms")
def purchase_terms(request: Request, user: User = Depends(RULES_READ)):
    with request.app.state.engine.connect() as conn:
        query = scoped_query(conn, request, user, False)
    if "medicineIds" in query:
        value = query["medicineIds"]
        parts = value if isinstance(value, list) else value.split(",")
        query["medicineIds"] = [p.strip() for p in parts if p.strip()]
    dto.check(query, TERMS_QUERY)
    data = read(request, lambda c: service.supplier_terms(c, user.tenant_id, query))
    return ok(_costed(request, user, data, ("listRate", "contractRate")),
              "Supplier purchase terms built")


@router.get("/rate-rules/preview")
def preview(request: Request, user: User = Depends(PREVIEW)):
    query = query_dto(request, user, PREVIEW_QUERY, number="quantity")
    return ok(read(request, lambda c: service.preview(c, user.tenant_id, query)),
              "Rate preview built")

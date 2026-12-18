"""TenantPharmacyGatewayController: the Payment Gateway screen and a bill's payment link."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core.nest_rules import params_dto, parse_uuid_pipe
from app.core.pharmacy_core2 import PREFIX, allow, read
from app.core.pharmacy_http import ok, query_dto
from app.core.pharmacy_values import plain
from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import paginated
from app.common.pipes.pagination import parse_query
from app.modules.pharmacy_gateway.service import pharmacy_gateway_service as service
from app.modules.pharmacy_gateway.dto.pharmacy_gateway_dto import EVENT_QUERY, LINK_QUERY

VIEW = require_permission("tenant:pharmacy.billing:payment",
                          "tenant:settings.payment-gateway:read")
PAYMENT = require_permission("tenant:pharmacy.billing:payment")
ISSUE = allow("dispensing:issue")

router = APIRouter(prefix=PREFIX, tags=["tenant-pharmacy-payment-gateway"])


@router.get("/payment-gateway/status")
def get_status(request: Request, user: User = Depends(VIEW)):
    query_dto(request, user)
    return ok(read(request, lambda c: service.status(c, user.tenant_id)),
              "Payment gateway status retrieved")


@router.get("/payment-gateway/links")
def list_links(request: Request, user: User = Depends(VIEW)):
    query = query_dto(request, user, LINK_QUERY, number="page limit")
    rows, meta, links = service.list_links(request.app.state.engine, user.tenant_id, query,
                                           parse_query(request))
    return plain(paginated(rows, meta, links, "Payment links retrieved"))


@router.get("/payment-gateway/events")
def list_events(request: Request, user: User = Depends(VIEW)):
    query = query_dto(request, user, EVENT_QUERY, number="page limit")
    rows, meta, links = service.list_events(request.app.state.engine, user.tenant_id, query,
                                            parse_query(request))
    return plain(paginated(rows, meta, links, "Gateway events retrieved"))


@router.post("/payment-gateway/links/{link_id}/reconcile", status_code=201)
async def reconcile_link(link_id: str, request: Request, user: User = Depends(PAYMENT)):
    query_dto(request, user)
    parse_uuid_pipe(link_id)
    data = await run_in_threadpool(service.reconcile, request.app.state.engine, request, user,
                                   link_id)
    return ok(data, "Payment link reconciled")


@router.post("/pos/sales/{sale_id}/payment-link", status_code=201)
async def create_sale_link(sale_id: str, request: Request, user: User = Depends(ISSUE)):
    query_dto(request, user)
    params_dto(id=sale_id)
    data = await run_in_threadpool(service.create_sale_link, request.app.state.engine, request,
                                   user, sale_id)
    return ok(data, "Payment link ready")

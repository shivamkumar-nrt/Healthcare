"""TenantPharmacyController: supplier-bill list and the payables reports."""

from fastapi import APIRouter, Depends, Request

from app.common.guards.auth import User
from app.core.pharmacy_common import param_id
from app.core.pharmacy_core2 import PREFIX, allow, read
from app.core.pharmacy_http import ok, query_dto
from app.modules.pharmacy_core2_payables.service import pharmacy_core2_payables_service as service
from app.modules.pharmacy_core2_payables.dto.pharmacy_core2_payables_dto import AGEING, BILLS, DUE, STATEMENT

PAY = allow("accounting:read", "inventory:purchase")

router = APIRouter(prefix=PREFIX, tags=["tenant-pharmacy"])


@router.get("/supplier-bills")
def bills(request: Request, user: User = Depends(PAY)):
    with request.app.state.engine.connect() as conn:
        from app.core.pharmacy_scope import scoped_query
        query = scoped_query(conn, request, user, False)
    if "outstandingOnly" in query:
        query["outstandingOnly"] = query["outstandingOnly"] == "true"
    from app.core.dto import check
    check(query, BILLS)
    return ok(read(request, lambda c: service.list_bills(c, user.tenant_id, query)),
              "Supplier bills retrieved successfully")


@router.get("/payables/unbilled-receipts")
def unbilled(request: Request, user: User = Depends(PAY)):
    query_dto(request, user)
    return ok(read(request, lambda c: service.unbilled_receipts(c, user.tenant_id)),
              "Unbilled receipts retrieved")


@router.get("/payables/due-schedule")
def due_schedule(request: Request, user: User = Depends(PAY)):
    query = query_dto(request, user, DUE, number="withinDays")
    return ok(read(request, lambda c: service.due_schedule(c, user.tenant_id, query)),
              "Payment schedule built")


@router.get("/payables/ageing")
def ageing(request: Request, user: User = Depends(PAY)):
    query = query_dto(request, user, AGEING)
    return ok(read(request, lambda c: service.ageing(c, user.tenant_id, query)),
              "Payables ageing generated successfully")


@router.get("/suppliers/{supplier_id}/statement")
def statement(supplier_id: str, request: Request, user: User = Depends(PAY)):
    query = query_dto(request, user, STATEMENT)
    param_id(supplier_id)
    return ok(read(request, lambda c: service.statement(c, user.tenant_id, supplier_id, query)),
              "Statement generated successfully")


@router.get("/payables/rate-variance")
def rate_variance(request: Request, user: User = Depends(PAY)):
    query_dto(request, user)
    return ok(read(request, lambda c: service.rate_variance(c, user.tenant_id)),
              "Rate variance generated successfully")

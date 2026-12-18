"""TenantPharmacyController: revenue-share routes. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request

from app.common.guards.auth import User
from app.core.pharmacy_core2 import PREFIX, allow, awrite, may_costs, read
from app.core.pharmacy_http import ok, query_dto, read_body
from app.modules.pharmacy_core2_revenue.service import pharmacy_core2_revenue_service as service
from app.modules.pharmacy_core2_revenue.dto.pharmacy_core2_revenue_dto import AGREEMENT, STATEMENT

router = APIRouter(prefix=PREFIX, tags=["tenant-pharmacy"])


@router.get("/revenue-share/agreements")
def agreements(request: Request, user: User = Depends(allow("accounting:read"))):
    query_dto(request, user)
    data = read(request, lambda c: service.list_agreements(c, user.tenant_id))
    return ok(data, "Revenue share agreements retrieved")


@router.post("/revenue-share/agreements", status_code=201)
async def save(request: Request, user: User = Depends(allow("billing:payment"))):
    body = await read_body(
        request, AGREEMENT, {"slabs": {"number": "uptoAmount percent"}},
        boolean="includeTax netOfDiscounts netOfReturns deductCogs slabsAreMarginal isActive",
        number="minimumGuarantee paymentDueDays")
    data = await awrite(request, lambda c: service.save_agreement(c, request, user, body))
    return ok(data, "Revenue share agreement saved")


@router.get("/revenue-share/statement")
def statement(request: Request, user: User = Depends(allow("accounting:read"))):
    query = query_dto(request, user, STATEMENT)

    def work(conn):
        data = service.statement(conn, user.tenant_id, query)
        return data if may_costs(conn, user) else service.redact_costs(data)
    return ok(read(request, work), "Revenue share statement built")

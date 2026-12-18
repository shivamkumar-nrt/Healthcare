"""TenantPharmacyController: held bills, quote, POS settings, branch access, refill decline."""

from fastapi import APIRouter, Depends, Request

from app.core import dto
from app.core import pharmacy_pos_dto as shapes
from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.core.pharmacy_common import param_id
from app.core.pharmacy_core2 import PREFIX, allow, awrite, read, write
from app.core.pharmacy_http import ok, query_dto, read_body, uuid_field
from app.modules.pharmacy_pos_desk.service import pharmacy_pos_desk_service as service
from app.modules.pharmacy_pos_desk.dto.pharmacy_pos_desk_dto import DECLINE, HELD_QUERY

DISPENSING = allow("dispensing:issue")
BRANCH_ACCESS = require_permission(
    "tenant:pharmacy.dispensing:issue", "tenant:pharmacy.inventory:stock",
    "tenant:pharmacy.inventory:purchase", "tenant:pharmacy.billing:payment",
    "tenant:pharmacy.accounting:read", "tenant:pharmacy:multi-location")
router = APIRouter(prefix=PREFIX, tags=["tenant-pharmacy"])


@router.get("/pos/held-bills")
def list_held(request: Request, user: User = Depends(DISPENSING)):
    query = query_dto(request, user, HELD_QUERY)
    data = write(request, lambda c: service.list_held(c, user, query))
    return ok(data, "POS held bills retrieved successfully")


@router.post("/pos/held-bills", status_code=201)
async def create_held(request: Request, user: User = Depends(DISPENSING)):
    body = await read_body(request, shapes.HELD, nested=shapes.SALE_NESTED,
                           number=shapes.SALE_NUMBERS)
    data = await awrite(request, lambda c: service.create_held(c, request, user, body))
    return ok(data, "POS held bill created successfully")


@router.post("/pos/held-bills/{bill_id}/resume", status_code=201)
def resume(bill_id: str, request: Request, user: User = Depends(DISPENSING)):
    param_id(bill_id)
    data = write(request, lambda c: service.resume(c, request, user, bill_id))
    return ok(data, "POS held bill resumed successfully")


@router.delete("/pos/held-bills/{bill_id}")
def discard(bill_id: str, request: Request, user: User = Depends(DISPENSING)):
    param_id(bill_id)
    data = write(request, lambda c: service.discard(c, request, user, bill_id))
    return ok(data, "POS held bill discarded successfully")


@router.post("/pos/quote", status_code=201)
async def quote(request: Request, user: User = Depends(DISPENSING)):
    body = await read_body(request, shapes.QUOTE,
                           nested={"items": {"number": "qty discountPercent"}},
                           number="discountPercent deliveryCharge")
    data = await awrite(request, lambda c: service.quote(c, user, body))
    return ok(data, "Bill priced successfully")


@router.get("/branch-access")
def branch_access(request: Request, user: User = Depends(BRANCH_ACCESS)):
    query_dto(request, user)
    data = read(request, lambda c: service.branch_access(c, user))
    return ok(data, "Pharmacy branch access retrieved successfully")


@router.get("/pos/settings")
def settings(request: Request, user: User = Depends(DISPENSING)):
    query_dto(request, user)
    data = write(request, lambda c: service.settings(c, user))
    return ok(data, "POS settings retrieved successfully")


@router.post("/prescriptions/reorder-requests/{request_id}/decline", status_code=201)
async def decline(request_id: str, request: Request, user: User = Depends(DISPENSING)):
    body = await read_body(request, DECLINE)
    dto.check({"requestId": request_id}, {"requestId": uuid_field("requestId")})
    data = await awrite(request,
                        lambda c: service.decline(c, user, request_id, body.get("reason")))
    return ok(data, "Refill request declined")

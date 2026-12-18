"""Pharmacy money controller: refunds, supplier bills and payments, cash closures."""

from fastapi import APIRouter, Depends, Request

from app.core import dto
from app.common.guards.auth import User
from app.core.pharmacy_common import param_id
from app.core.pharmacy_core2 import PREFIX, allow, awrite, read
from app.core.pharmacy_http import ok, query_dto, read_body
from app.core.pharmacy_scope import scoped_query
from app.modules.pharmacy_pos_money.service import pharmacy_pos_money_service as service
from app.modules.pharmacy_pos_money.dto.pharmacy_pos_money_dto import (BILL, CLOSE, CLOSURES, PAYMENT, PREVIEW, REFUND,
                                                PARTS, REOPEN)

CLOSING = allow("billing:payment", "accounting:read")

router = APIRouter(prefix=PREFIX, tags=["tenant-pharmacy"])


@router.post("/credit-notes/{note_id}/refund", status_code=201)
async def refund(note_id: str, request: Request, user: User = Depends(allow("billing:refund"))):
    body = await read_body(request, REFUND, number="amount")
    param_id(note_id)
    data = await awrite(request, lambda c: service.refund(c, request, user, note_id, body))
    return ok(data, "Refund recorded")


@router.post("/supplier-bills", status_code=201)
async def create_bill(request: Request, user: User = Depends(allow("inventory:purchase"))):
    body = await read_body(request, BILL, number="subtotal roundOffAmount " + " ".join(PARTS))
    data = await awrite(request, lambda c: service.create_bill(c, request, user, body))
    return ok(data, "Supplier bill recorded successfully")


@router.post("/supplier-payments", status_code=201)
async def create_payment(request: Request, user: User = Depends(allow("inventory:purchase"))):
    body = await read_body(request, PAYMENT, nested={"allocations": {"number": "amount"},
                                                     "debitNotes": {"number": "amount"}},
                           number="amount")
    data = await awrite(request, lambda c: service.create_payment(c, request, user, body))
    return ok(data, "Supplier payment recorded successfully")


@router.get("/cash-closures/preview")
def preview(request: Request, user: User = Depends(CLOSING)):
    query = query_dto(request, user, PREVIEW, number="cashBanked openingFloat")
    return ok(read(request, lambda c: service.preview(c, user.tenant_id, query)),
              "Cash closure preview built")


@router.post("/cash-closures", status_code=201)
async def close_day(request: Request, user: User = Depends(allow("billing:payment"))):
    body = await read_body(request, CLOSE, number="countedCash cashBanked openingFloat")
    data = await awrite(request, lambda c: service.close_day(c, request, user, body))
    return ok(data, "Day closed")


@router.post("/cash-closures/{closure_id}/reopen", status_code=201)
async def reopen(closure_id: str, request: Request, user: User = Depends(allow("billing:payment"))):
    body = await read_body(request, REOPEN)
    param_id(closure_id)
    data = await awrite(request, lambda c: service.reopen(c, request, user, closure_id,
                                                          body["reason"]))
    return ok(data, "Cash closure reopened")


@router.get("/cash-closures")
def closures(request: Request, user: User = Depends(CLOSING)):
    with request.app.state.engine.connect() as conn:
        query = scoped_query(conn, request, user, True)
    if "includeReopened" in query:
        query["includeReopened"] = query["includeReopened"] == "true"
    dto.check(query, CLOSURES)
    return ok(read(request, lambda c: service.closures(c, user.tenant_id, query)),
              "Cash closures retrieved")

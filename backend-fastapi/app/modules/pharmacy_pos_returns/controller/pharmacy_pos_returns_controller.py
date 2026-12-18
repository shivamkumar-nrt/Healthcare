"""Credit-note controller: POST credit-notes, the credit-note slip, POST pos/sales/:id/cancel."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.core.pharmacy_common import param_id
from app.core.pharmacy_core2 import PREFIX, allow, read
from app.core.pharmacy_http import ok, query_dto, read_body
from app.modules.pharmacy_pos_returns.service import pharmacy_pos_returns_service as service
from app.modules.pharmacy_pos_returns.dto.pharmacy_pos_returns_dto import CANCEL, CREDIT_NOTE

ISSUE = allow("dispensing:issue")
REFUND = allow("billing:refund")
RECORDS = require_permission("tenant:nav.pharmacy.sales-records:read",
                             "tenant:pharmacy.billing:refund", "tenant:pharmacy.dispensing:issue")

router = APIRouter(prefix=PREFIX, tags=["tenant-pharmacy"])


@router.post("/credit-notes", status_code=201)
async def create_credit_note(request: Request, user: User = Depends(ISSUE)):
    body = await read_body(request, CREDIT_NOTE, nested={"items": {"number": "qty"}})
    data = await run_in_threadpool(service.raise_credit_note, request, user, body)
    return ok(data, "Credit note raised successfully")


@router.get("/credit-notes/{note_id}/document")
def credit_note_document(note_id: str, request: Request, user: User = Depends(RECORDS)):
    query_dto(request, user)
    param_id(note_id)
    data = read(request, lambda c: service.document(c, user, note_id))
    return ok(data, "Credit note retrieved successfully")


@router.post("/pos/sales/{sale_id}/cancel", status_code=201)
async def cancel_sale(sale_id: str, request: Request, user: User = Depends(REFUND)):
    body = await read_body(request, CANCEL)
    param_id(sale_id)
    data = await run_in_threadpool(service.cancel_and_view, request, user, sale_id, body)
    return ok(data, "POS sale cancelled successfully")

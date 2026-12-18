"""TenantPharmacyController: checkout and collecting money against a due."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.pharmacy_common import param_id
from app.core.pharmacy_core2 import PREFIX, allow
from app.core.pharmacy_http import ok, read_body
from app.modules.pharmacy_pos_billing.service import pharmacy_pos_billing_service as service
from app.modules.pharmacy_pos_billing.dto.pharmacy_pos_billing_dto import COLLECT, COLLECT_NESTED, CHECKOUT, SALE_NESTED, SALE_NUMBERS

DISPENSING = allow("dispensing:issue")
router = APIRouter(prefix=PREFIX, tags=["tenant-pharmacy"])


@router.post("/pos/checkouts", status_code=201)
async def checkout(request: Request, user: User = Depends(DISPENSING)):
    body = await read_body(request, CHECKOUT, nested=SALE_NESTED, number=SALE_NUMBERS)
    data = await run_in_threadpool(service.checkout_sale, request, user, body)
    return ok(data, "POS checkout completed successfully")


@router.post("/pos/sales/{sale_id}/payments", status_code=201)
async def collect(sale_id: str, request: Request, user: User = Depends(DISPENSING)):
    body = await read_body(request, COLLECT, nested=COLLECT_NESTED)
    param_id(sale_id)
    data = await run_in_threadpool(service.collect_payment, request, user, sale_id, body)
    return ok(data, "Payment collected successfully")

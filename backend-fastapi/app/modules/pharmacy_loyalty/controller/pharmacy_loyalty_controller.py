"""TenantPharmacyLoyaltyController: HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.nest_rules import parse_uuid_pipe
from app.core.pharmacy_core2 import PREFIX, allow, write
from app.core.pharmacy_http import ok, read_body
from app.modules.pharmacy_loyalty.service import pharmacy_loyalty_service as service
from app.modules.pharmacy_loyalty.dto.pharmacy_loyalty_dto import REDEEM

COUNTER = allow("dispensing:issue", "billing:payment")

router = APIRouter(prefix=f"{PREFIX}/loyalty", tags=["tenant-pharmacy"])


@router.get("/{patient_id}")
def statement(patient_id: str, request: Request, user: User = Depends(COUNTER)):
    parse_uuid_pipe(patient_id)
    # Writes: reading the terms creates the POS settings row on first use.
    return ok(write(request, lambda c: service.statement(c, user.tenant_id, patient_id)),
              "Loyalty points retrieved")


@router.post("/{patient_id}/redeem", status_code=201)
async def redeem(patient_id: str, request: Request, user: User = Depends(COUNTER)):
    body = await read_body(request, REDEEM, number="points")
    parse_uuid_pipe(patient_id)
    data = await run_in_threadpool(write, request, lambda c: service.redeem(
        c, user, patient_id, int(body["points"])))
    return ok(data, "Points converted to advance")

"""TenantPharmacyController: a patient's advance."""

from fastapi import APIRouter, Depends, Request

from app.common.guards.auth import User
from app.core.pharmacy_common import pipe_uuid
from app.core.pharmacy_core2 import PREFIX, allow, awrite
from app.core.pharmacy_http import ok, read_body
from app.modules.pharmacy_core2_money.service import pharmacy_core2_money_service as service
from app.modules.pharmacy_core2_money.dto.pharmacy_core2_money_dto import TOP_UP

router = APIRouter(prefix=PREFIX, tags=["tenant-pharmacy"])


@router.post("/wallet/{patient_id}/top-up", status_code=201)
async def wallet_top_up(patient_id: str, request: Request,
                        user: User = Depends(allow("billing:payment"))):
    body = await read_body(request, TOP_UP, number="amount")
    pipe_uuid(patient_id)
    data = await awrite(request, lambda c: service.top_up(c, user, patient_id, body))
    return ok(data, "Advance topped up successfully")

"""PharmacyPublicController: unauthenticated, the confirmation carries its own tenant."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core.dto import check
from app.core.pharmacy_http import ok
from app.common.guards.throttle import enforce_throttle
from app.common.pipes.validation import read_json
from app.modules.pharmacy_public.service import pharmacy_public_service as service
from app.modules.pharmacy_public.dto.pharmacy_public_dto import DELIVERY

router = APIRouter(prefix="/api/v1/pharmacy/public", tags=["pharmacy"],
                   dependencies=[Depends(enforce_throttle)])


@router.post("/refill-confirm/{token}", status_code=201)
async def confirm_refill(token: str, request: Request):
    data = await run_in_threadpool(service.confirm, request.app.state.engine, token)
    return ok(data, "This refill was already confirmed" if data["status"] == "already_confirmed"
              else "No repeat is left on this prescription; a review with the doctor is needed"
              if data["status"] == "review_needed" else "Refill confirmed with the pharmacy")


@router.post("/refill-confirm/{token}/delivery", status_code=201)
async def request_delivery(token: str, request: Request):
    body = check(await read_json(request), DELIVERY)
    data = await run_in_threadpool(service.request_delivery, request.app.state.engine, token,
                                   body)
    return ok(data, "The pharmacy will send this refill to your address")

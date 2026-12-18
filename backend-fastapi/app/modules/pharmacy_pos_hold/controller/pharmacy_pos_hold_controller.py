"""TenantPharmacyController: POST reservations and POST reservations/:id/collect."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.pharmacy_common import pipe_uuid
from app.core.pharmacy_core2 import PREFIX, allow
from app.core.pharmacy_http import ok, read_body
from app.modules.pharmacy_pos_hold.service import pharmacy_pos_hold_service as service
from app.modules.pharmacy_pos_hold.dto.pharmacy_pos_hold_dto import COLLECT, CREATE, LINES

ISSUE = allow("dispensing:issue")
router = APIRouter(prefix=PREFIX, tags=["tenant-pharmacy"])


@router.post("/reservations", status_code=201)
async def create(request: Request, user: User = Depends(ISSUE)):
    body = await read_body(request, CREATE, nested=LINES, number="holdForHours")
    data = await run_in_threadpool(service.create_reservation, request, user, body)
    return ok(data, "Stock reserved successfully")


@router.post("/reservations/{reservation_id}/collect", status_code=201)
async def collect(reservation_id: str, request: Request, user: User = Depends(ISSUE)):
    body = await read_body(request, COLLECT, number="paidAmount")
    pipe_uuid(reservation_id)
    data = await run_in_threadpool(service.collect_reservation, request, user, reservation_id, body)
    return ok(data, "Reservation collected")

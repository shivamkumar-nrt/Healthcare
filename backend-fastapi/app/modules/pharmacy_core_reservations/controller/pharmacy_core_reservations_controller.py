"""TenantPharmacyController: reservations (list, payment-link, paid, release).

HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import check
from app.common.guards.permission_guard import require_permission
from app.core.pharmacy_common import body_of, pipe_uuid
from app.core.pharmacy_http import ok, query_dto
from app.modules.pharmacy_core_reservations.service import pharmacy_core_reservations_service as service
from app.modules.pharmacy_core_reservations.service import pharmacy_core_reservations_payment_link_service as payment_link
from app.modules.pharmacy_core_reservations.dto.pharmacy_core_reservations_dto import PAID, QUERY, RELEASE
from app.modules.pharmacy_core_reservations.entity.pharmacy_core_reservations_entity import ISSUE_PERMISSION, PAYMENT_PERMISSION

ISSUE = require_permission(ISSUE_PERMISSION)
PAYMENT = require_permission(PAYMENT_PERMISSION)

router = APIRouter(prefix="/api/v1/pharmacy", tags=["tenant-pharmacy"])


async def _write(request: Request, reservation_id: str, fields: dict, act):
    body = await body_of(request)

    def run():
        check(body, fields)
        pipe_uuid(reservation_id)
        return service.write(request.app.state.engine, act, body)
    return await run_in_threadpool(run)


@router.get("/reservations")
def list_reservations(request: Request, user: User = Depends(ISSUE)):
    query = query_dto(request, user, QUERY)
    data = service.list_reservations(request.app.state.engine, user.tenant_id, query)
    return ok(data, "Reservations retrieved successfully")


@router.post("/reservations/{reservation_id}/payment-link", status_code=201)
async def create_payment_link(reservation_id: str, request: Request,
                              user: User = Depends(PAYMENT)):
    pipe_uuid(reservation_id)
    data = await run_in_threadpool(payment_link.create, request.app.state.engine, request, user,
                                   reservation_id)
    return ok(data, "Payment link created")


@router.post("/reservations/{reservation_id}/paid", status_code=201)
async def mark_paid(reservation_id: str, request: Request, user: User = Depends(PAYMENT)):
    data = await _write(request, reservation_id, PAID, lambda c, body: service.mark_paid(
        c, request, user, reservation_id, body.get("reference")))
    return ok(data, "Reservation marked paid")


@router.post("/reservations/{reservation_id}/release", status_code=201)
async def release(reservation_id: str, request: Request, user: User = Depends(ISSUE)):
    data = await _write(request, reservation_id, RELEASE, lambda c, body: service.release(
        c, request, user, reservation_id, body["reason"]))
    return ok(data, "Reservation released")

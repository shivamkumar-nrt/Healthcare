"""Blood bank reservations controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.blood_bank import http
from app.core.blood_bank.core import context
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.blood_bank_reservations.service import blood_bank_reservations_service as service
from app.modules.blood_bank_reservations.dto.blood_bank_reservations_dto import FIELDS, LIST, PAGE_CHANGES, RELEASE

READ = http.guard("tenant:blood_bank.reservation:read")
CREATE = http.guard("tenant:blood_bank.reservation:create")
UPDATE = http.guard("tenant:blood_bank.reservation:update")

router = APIRouter(prefix="/api/v1/blood-bank/reservations",
                   tags=["tenant-blood-bank-reservations"])


@router.get("")
def list_reservations(request: Request, user: User = Depends(READ)):
    query = http.check_query(request, LIST, PAGE_CHANGES)
    return paginated(*service.list_reservations(request, user.tenant_id, query),
                     "Reservations retrieved successfully")


@router.get("/{reservation_id}")
def get_reservation(reservation_id: str, request: Request, user: User = Depends(READ)):
    data = service.get(request.app.state.engine, user.tenant_id, http.id_param(reservation_id))
    return success(data, "Reservation retrieved successfully")


@router.post("", status_code=201)
async def create_reservation(request: Request, user: User = Depends(CREATE)):
    dto = http.check(await read_json(request), FIELDS)
    data = await run_in_threadpool(service.create, request.app.state.engine,
                                   context(request, user), dto)
    return success(data, "Reservation created successfully", 201)


@router.post("/{reservation_id}/release")
async def release_reservation(reservation_id: str, request: Request,
                              user: User = Depends(UPDATE)):
    http.id_param(reservation_id)
    dto = http.check(await read_json(request), RELEASE, {"reason": http.trim})
    data = await run_in_threadpool(service.release, request.app.state.engine,
                                   context(request, user), reservation_id, dto["reason"])
    return success(data, "Reservation released successfully")

"""/api/v1/patient-portal/booking/appointments"""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import check
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.patient_portal_auth.service.patient_portal_auth_common_service import patient_only
from app.modules.patient_portal_booking.service import patient_portal_booking_service as service
from app.modules.patient_portal_booking.dto.patient_portal_booking_dto import CREATE, RESCHEDULE
from app.modules.patient_portal_public.dto.patient_portal_public_dto import DATE, query_of
from app.modules.patient_portal_visits.controller.patient_portal_visits_controller import require_uuid

router = APIRouter(prefix="/api/v1/patient-portal/booking/appointments",
                   tags=["patient-portal-booking"])


@router.get("/{appointment_id}/availability")
def availability(appointment_id: str, request: Request, user: User = Depends(patient_only)):
    query = check(query_of(request), {"appointmentDate": DATE})
    require_uuid(appointment_id)
    data = service.availability(request, user, appointment_id, query["appointmentDate"])
    return success(data, "Patient reschedule availability retrieved successfully")


@router.post("", status_code=201)
async def create(request: Request, user: User = Depends(patient_only)):
    dto = check(await read_json(request), CREATE)
    data = await run_in_threadpool(service.create, request, user, dto,
                                   request.headers.get("idempotency-key"))
    return success(data, "Patient booking appointment created successfully")


@router.patch("/{appointment_id}/reschedule")
async def reschedule(appointment_id: str, request: Request, user: User = Depends(patient_only)):
    dto = check(await read_json(request), RESCHEDULE)
    require_uuid(appointment_id)
    data = await run_in_threadpool(service.reschedule, request, user, appointment_id, dto)
    return success(data, "Patient booking appointment rescheduled successfully")


@router.patch("/{appointment_id}/cancel")
def cancel(appointment_id: str, request: Request, user: User = Depends(patient_only)):
    require_uuid(appointment_id)
    data = service.cancel(request, user, appointment_id)
    return success(data, "Patient booking appointment cancelled successfully")

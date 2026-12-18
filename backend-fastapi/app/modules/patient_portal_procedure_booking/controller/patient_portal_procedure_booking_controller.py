"""Patient procedure booking controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import check
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.patient_portal_auth.service.patient_portal_auth_common_service import patient_only
from app.modules.patient_portal_procedure_booking.service import patient_portal_procedure_booking_service as service
from app.modules.patient_portal_procedure_booking.dto.patient_portal_procedure_booking_dto import CREATE

router = APIRouter(prefix="/api/v1/patient-portal/booking/procedures",
                   tags=["patient-portal-booking"])


@router.post("", status_code=201)
async def create(request: Request, user: User = Depends(patient_only)):
    dto = check(await read_json(request), CREATE)
    data = await run_in_threadpool(service.create, request, user.id, dto)
    return success(data, "Patient procedure booking created successfully")

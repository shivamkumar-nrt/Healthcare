"""Booking controller: HTTP routes only. Logic lives in the service files."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User, is_uuid
from app.core.dto import check
from app.common.filters.errors import bad_request
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.booking.service import booking_packages_service as packages
from app.modules.booking.service import booking_providers_service as providers
from app.modules.booking.service import booking_snapshot_service as snapshot
from app.modules.booking.service import booking_visit_writes_service as visit_writes
from app.modules.booking.service import booking_visits_service as visits
from app.modules.booking.dto.booking_dto import PACKAGE, PROVIDER_QUERY, SITTING
from app.modules.booking.dto.booking_visit_dto import CREATE, UPDATE, validate

PROVIDERS = require_permission(
    "tenant:opd.appointment:booking", "tenant:procedure.workflow:create",
    "tenant:procedure.workflow:read",
)
BOOKING = require_permission("tenant:opd.appointment:booking")
SELL = require_permission("tenant:procedure.packages:create")
SIT = require_permission("tenant:procedure.workflow:create")
VISIT = require_permission("tenant:opd.appointment:booking",
                           "tenant:procedure.workflow:create")

router = APIRouter(prefix="/api/v1/booking", tags=["tenant-booking"])


def _uuid(value: str) -> str:
    """ParseUUIDPipe."""
    if not is_uuid(value):
        raise bad_request("Validation failed (uuid is expected)")
    return value.lower()


@router.get("/providers")
def list_providers(request: Request, user: User = Depends(PROVIDERS)):
    query = {}
    for key in request.query_params:
        values = request.query_params.getlist(key)
        query[key] = values[0] if len(values) == 1 else values
    check(query, PROVIDER_QUERY)
    data = providers.list_providers(request, user, query.get("type") or "doctor",
                                    query.get("branchId"))
    return success(data, "Providers retrieved successfully")


@router.get("/patients/{patient_id}/snapshot")
def get_snapshot(patient_id: str, request: Request, user: User = Depends(BOOKING)):
    return success(snapshot.get_snapshot(request, user, _uuid(patient_id)),
                   "Patient booking snapshot retrieved successfully")


@router.get("/patients/{patient_id}/packages")
def list_packages(patient_id: str, request: Request, user: User = Depends(BOOKING)):
    return success(packages.list_for_patient(request, user, _uuid(patient_id)),
                   "Patient packages retrieved successfully")


@router.post("/patients/{patient_id}/packages", status_code=201)
async def create_package(patient_id: str, request: Request, user: User = Depends(SELL)):
    patient_id = _uuid(patient_id)
    dto = check(await read_json(request), PACKAGE)
    data = await run_in_threadpool(packages.create_package, request, user, patient_id, dto)
    return success(data, "Patient package created successfully")


@router.post("/patients/{patient_id}/packages/{package_id}/sittings", status_code=201)
async def book_sitting(patient_id: str, package_id: str, request: Request,
                       user: User = Depends(SIT)):
    patient_id, package_id = _uuid(patient_id), _uuid(package_id)
    dto = check(await read_json(request), SITTING)
    data = await run_in_threadpool(
        packages.book_sitting, request, user, patient_id, package_id, dto
    )
    return success(data, "Package sitting booked successfully")


@router.post("/visits", status_code=201)
async def create_visit(request: Request, user: User = Depends(VISIT)):
    dto = validate(await read_json(request), CREATE)
    data = await run_in_threadpool(visit_writes.create, request, user, dto)
    return success(data, "Visit booked successfully")


@router.put("/visits/by-appointment/{appointment_id}")
async def update_visit(appointment_id: str, request: Request, user: User = Depends(BOOKING)):
    # Body faults are reported before a malformed id, as NestJS's pipes finish.
    dto = validate(await read_json(request), UPDATE)
    data = await run_in_threadpool(visit_writes.update, request, user, _uuid(appointment_id),
                                   dto)
    return success(data, "Visit updated successfully")


@router.get("/visits/by-appointment/{appointment_id}")
def visit_for_edit(appointment_id: str, request: Request, user: User = Depends(BOOKING)):
    return success(visits.edit_state(request.app.state.engine, user, _uuid(appointment_id)),
                   "Visit retrieved for editing")


@router.post("/visits/{visit_id}/confirm", status_code=201)
def confirm_visit(visit_id: str, request: Request, user: User = Depends(BOOKING)):
    data = visits.confirm(request.app.state.engine, user.tenant_id, _uuid(visit_id),
                          request.query_params.getlist("resend") == ["true"])
    return success(data, "Visit confirmation dispatched")

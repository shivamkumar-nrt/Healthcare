"""/api/v1/patient-portal/public: no sign-in, the clinic comes from the request host.
Routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core.dto import check
from app.common.interceptors.response import success
from app.common.guards.throttle import enforce_throttle
from app.common.pipes.validation import read_json
from app.modules.patient_portal_auth.service.patient_portal_auth_common_service import tenant_slug
from app.modules.patient_portal_public.service import patient_portal_public_service as service
from app.modules.patient_portal_public.service import patient_portal_public_browse_service as service_browse
from app.modules.patient_portal_public.dto.patient_portal_public_dto import AVAILABILITY, DATE, ENQUIRY, VISIT_TYPES, query_of

__all__ = ["router", "DATE", "VISIT_TYPES", "AVAILABILITY", "query_of"]

router = APIRouter(prefix="/api/v1/patient-portal/public", tags=["patient-portal-public"],
                   dependencies=[Depends(enforce_throttle)])


def _slug(request: Request) -> str:
    return tenant_slug(request) or "admin"


def _read(request: Request, build):
    return service.read(request.app.state.engine, build)


def _for_clinic(request: Request, build):
    return service.for_clinic(request.app.state.engine, _slug(request), build)


@router.get("/doctors")
def doctors(request: Request):
    data = _read(request, lambda conn: service.doctors(conn, _slug(request)))
    return success(data, "Public clinic doctors retrieved successfully")


@router.get("/branches")
def branches(request: Request):
    data = _read(request, lambda conn: service.branches(conn, _slug(request)))
    return success(data, "Public clinic branches retrieved successfully")


@router.get("/doctors/{doctor_id}")
def doctor(doctor_id: str, request: Request):
    data = _read(request, lambda conn: service.doctor(conn, _slug(request), doctor_id))
    return success(data, "Public clinic doctor retrieved successfully")


@router.get("/booking/doctors")
def booking_doctors(request: Request):
    data = _for_clinic(request, service_browse.booking_doctors)
    return success(data, "Public booking doctors retrieved successfully")


@router.get("/booking/availability")
def booking_availability(request: Request):
    query = check(query_of(request), AVAILABILITY)
    data = _for_clinic(
        request, lambda conn, tenant: service_browse.availability(conn, tenant, query))
    return success(data, "Public booking availability retrieved successfully")


@router.get("/booking/procedures/catalog")
def procedure_catalog(request: Request):
    data = _for_clinic(request, service_browse.procedure_options)
    return success(data, "Public procedure catalog retrieved successfully")


@router.get("/booking/procedures/packages")
def procedure_packages(request: Request):
    data = _for_clinic(request, service_browse.package_options)
    return success(data, "Public procedure packages retrieved successfully")


@router.post("/contact-enquiries", status_code=201)
async def contact_enquiry(request: Request):
    body = check(await read_json(request), ENQUIRY)
    data = await run_in_threadpool(
        service.contact_enquiry, request.app.state.engine, _slug(request), body)
    return success(data, "Website enquiry submitted successfully")

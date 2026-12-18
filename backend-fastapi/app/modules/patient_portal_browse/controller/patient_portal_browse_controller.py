"""/api/v1/patient-portal/clinic-doctors and the booking lists."""

from fastapi import APIRouter, Depends, Request

from app.common.guards.auth import User
from app.core.dto import Field, check, uuid_value
from app.common.interceptors.response import success
from app.modules.patient_portal_auth.service.patient_portal_auth_common_service import patient_only
from app.modules.patient_portal_browse.service import patient_portal_browse_service as service
from app.modules.patient_portal_documents.service.patient_portal_documents_service import clinic_ids
from app.modules.patient_portal_notifications.service.patient_portal_notifications_service import require_patient
from app.modules.patient_portal_public.service import patient_portal_public_browse_service as browse
from app.modules.patient_portal_public.dto.patient_portal_public_dto import AVAILABILITY, query_of

TENANT = {"tenantId": Field(*uuid_value("tenantId"))}

router = APIRouter(prefix="/api/v1/patient-portal", tags=["patient-portal-browse"])


def _at_clinic(request: Request, user: User, tenant_id: str, build):
    """assertPatientExists, resolveBookableTenant, then that clinic's list."""
    with request.app.state.engine.connect() as conn:
        require_patient(conn, user.id)
        browse.bookable_tenant(conn, tenant_id)
        return build(conn, tenant_id)


@router.get("/clinic-doctors")
def clinic_doctors(request: Request, user: User = Depends(patient_only)):
    tenant_ids = clinic_ids(request.app.state.engine, user.id)
    with request.app.state.engine.connect() as conn:
        data = service.clinic_doctors(conn, tenant_ids)
    return success(data, "Patient clinic doctors retrieved successfully")


@router.get("/booking/tenants")
def booking_tenants(request: Request, user: User = Depends(patient_only)):
    with request.app.state.engine.connect() as conn:
        require_patient(conn, user.id)
        data = service.booking_tenants(conn)
    return success(data, "Patient booking tenants retrieved successfully")


@router.get("/booking/doctors")
def booking_doctors(request: Request, user: User = Depends(patient_only)):
    tenant_id = check(query_of(request), TENANT)["tenantId"]
    data = _at_clinic(request, user, tenant_id, browse.booking_doctors)
    return success(data, "Patient booking doctors retrieved successfully")


@router.get("/booking/availability")
def booking_availability(request: Request, user: User = Depends(patient_only)):
    query = check(query_of(request), {**TENANT, **AVAILABILITY})
    data = _at_clinic(request, user, query["tenantId"],
                      lambda conn, tenant: browse.availability(conn, tenant, query))
    return success(data, "Patient booking availability retrieved successfully")


@router.get("/booking/procedures/catalog")
def procedure_catalog(request: Request, user: User = Depends(patient_only)):
    tenant_id = check(query_of(request), TENANT)["tenantId"]
    data = _at_clinic(request, user, tenant_id, browse.procedure_options)
    return success(data, "Patient procedure catalog retrieved successfully")


@router.get("/booking/procedures/packages")
def procedure_packages(request: Request, user: User = Depends(patient_only)):
    tenant_id = check(query_of(request), TENANT)["tenantId"]
    data = _at_clinic(request, user, tenant_id, browse.package_options)
    return success(data, "Patient procedure packages retrieved successfully")

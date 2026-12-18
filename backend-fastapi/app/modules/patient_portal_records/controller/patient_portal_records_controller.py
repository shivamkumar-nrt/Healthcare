"""/api/v1/patient-portal/records, /emr and /health-record"""

from fastapi import APIRouter, Depends, Request

from app.common.guards.auth import User
from app.common.interceptors.response import success
from app.modules.patient_portal_auth.service.patient_portal_auth_common_service import patient_only
from app.modules.patient_portal_documents.service.patient_portal_documents_service import clinic_ids
from app.modules.patient_portal_records.service import patient_portal_records_service as service
from app.modules.patient_portal_records.service import patient_portal_records_emr_service as emr

router = APIRouter(prefix="/api/v1/patient-portal", tags=["patient-portal-records"])


def _read(request: Request, user: User, build):
    linked = clinic_ids(request.app.state.engine, user.id)
    with request.app.state.engine.connect() as conn:
        return build(conn, user.id, linked)


@router.get("/records")
def records(request: Request, user: User = Depends(patient_only)):
    data = _read(request, user, service.records)
    return success(data, "Patient records retrieved successfully")


@router.get("/emr")
def medical_summary(request: Request, user: User = Depends(patient_only)):
    return success(_read(request, user, emr.build), "Patient EMR retrieved successfully")


@router.get("/health-record")
def health_record(request: Request, user: User = Depends(patient_only)):
    data = _read(request, user, service.health_records)
    return success(data, "Patient health record retrieved successfully")

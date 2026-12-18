"""/api/v1/patient-portal: dashboard, prescriptions, reorder and the patient's PDF downloads."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.core.dto import check
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.patient_portal_auth.service.patient_portal_auth_common_service import patient_only
from app.modules.patient_portal_prescriptions.service import patient_portal_prescriptions_service as service
from app.modules.patient_portal_prescriptions.service import patient_portal_prescriptions_pdfs_service as pdfs
from app.modules.patient_portal_prescriptions.dto.patient_portal_prescriptions_dto import reorder_fields
from app.modules.patient_portal_visits.controller.patient_portal_visits_controller import pdf, require_uuid

router = APIRouter(prefix="/api/v1/patient-portal", tags=["patient-portal-prescriptions"])


@router.get("/dashboard")
async def dashboard(request: Request, user: User = Depends(patient_only)):
    data = await run_in_threadpool(service.dashboard, request.app.state.engine, user.id)
    return success(data, "Patient portal dashboard retrieved successfully")


@router.get("/prescriptions")
async def prescriptions(request: Request, user: User = Depends(patient_only)):
    from app.modules.patient_portal_documents.service.patient_portal_documents_service import clinic_ids
    engine = request.app.state.engine

    def build():
        return service.prescriptions(engine, user.id, clinic_ids(engine, user.id))

    return success(await run_in_threadpool(build), "Patient prescriptions retrieved successfully")


@router.post("/prescriptions/{prescription_id}/reorder", status_code=201)
async def reorder(prescription_id: str, request: Request, user: User = Depends(patient_only)):
    body = await read_json(request)
    dto = check(body, reorder_fields(body if isinstance(body, dict) else {}))
    require_uuid(prescription_id)
    data = await run_in_threadpool(service.reorder, request.app.state.engine, user.id,
                                   prescription_id, dto)
    return success(data, "Reorder request sent to the clinic")


@router.get("/prescriptions/{prescription_id}/pdf")
async def prescription_document(prescription_id: str, request: Request,
                                user: User = Depends(patient_only)):
    require_uuid(prescription_id)
    name, content = await run_in_threadpool(
        pdfs.prescription, request.app.state.engine, user.id, prescription_id)
    return pdf(request, name, content)


@router.get("/lab-reports/{order_id}/pdf")
async def lab_report_document(order_id: str, request: Request, user: User = Depends(patient_only)):
    name, content = await run_in_threadpool(
        pdfs.lab_report, request.app.state.engine, user.id, order_id)
    return pdf(request, name, content)


@router.get("/appointments/{appointment_id}/summary/pdf")
async def appointment_summary_document(appointment_id: str, request: Request,
                                       user: User = Depends(patient_only)):
    require_uuid(appointment_id)
    name, content = await run_in_threadpool(
        pdfs.appointment_summary, request.app.state.engine, user.id, appointment_id)
    return pdf(request, name, content)


@router.get("/vitals/{vital_id}/pdf")
async def vital_document(vital_id: str, request: Request, user: User = Depends(patient_only)):
    name, content = await run_in_threadpool(
        pdfs.vital, request.app.state.engine, user.id, vital_id)
    return pdf(request, name, content)


@router.get("/emr/pdf")
async def emr_document(request: Request, user: User = Depends(patient_only)):
    name, content = await run_in_threadpool(pdfs.emr_summary, request.app.state.engine, user.id)
    return pdf(request, name, content)

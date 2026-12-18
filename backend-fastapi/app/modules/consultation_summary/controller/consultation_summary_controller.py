"""The unported routes of appointments.controller.ts: prescription save and send, the printed
documents, the meeting retry and the AI routes."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User, is_uuid
from app.core.branches import assert_branch_allowed
from app.core.dto import Field, check, one_of, uuid_value
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.appointments.service import appointments_mapper_service as mapper
from app.modules.appointments.service import appointments_reads_service as reads
from app.modules.consultation_summary.dto import consultation_summary_dto as prescription_dto
from app.modules.consultation_summary.service import consultation_summary_ai_service as ai
from app.modules.consultation_summary.service import consultation_summary_pdf_service as pdf
from app.modules.consultation_summary.service import consultation_summary_prescription_service as prescription_write
from app.modules.consultation_summary.service import consultation_summary_view_service as view
from app.modules.patient_portal_visits.controller.patient_portal_visits_controller import pdf as pdf_response
from app.modules.settings.service import calling

router = APIRouter(prefix="/api/v1/appointments", tags=["tenant-appointments"])

EMR_KEY, VIEW_KEY = "tenant:opd.consultation:emr", "tenant:opd.consultation:view"
EMR = require_permission(EMR_KEY)
CLINICAL = require_permission(EMR_KEY, VIEW_KEY)
BOOK = require_permission("tenant:opd.appointment:booking")
SUMMARY = require_permission(EMR_KEY, VIEW_KEY, "tenant:diagnostics.laboratory:results",
                             "tenant:procedure.workflow:read")
SECTION = require_permission(
    "tenant:opd.appointment:booking", EMR_KEY, VIEW_KEY, "tenant:diagnostics.laboratory:orders",
    "tenant:diagnostics.laboratory:results", "tenant:procedure.workflow:read",
    "tenant:finance.billing:invoice")


def _id(value: str, key: str = "id") -> None:
    check({key: value}, {key: Field(*uuid_value(key))})


def _engine(request: Request):
    return request.app.state.engine


@router.put("/{appointment_id}/prescription")
async def save_prescription(appointment_id: str, request: Request, user: User = Depends(EMR)):
    dto = prescription_dto.validate(await read_json(request))
    _id(appointment_id)
    data = await run_in_threadpool(prescription_write.upsert, request, user, appointment_id, dto)
    return success(data, "Appointment prescription updated successfully")


@router.post("/{appointment_id}/prescription/send", status_code=201)
async def send_prescription(appointment_id: str, request: Request, user: User = Depends(EMR)):
    _id(appointment_id)
    data = await run_in_threadpool(prescription_write.send, request, user, appointment_id)
    return success(data, "Appointment prescription sent successfully")


def _document(path: str, build, guard=CLINICAL) -> None:
    async def endpoint(appointment_id: str, request: Request, user: User = Depends(guard)):
        _id(appointment_id)
        extra = ()
        if build is pdf.summary:
            asked = request.query_params.getlist("template")
            extra = (asked[0] if len(asked) == 1 else None,)
        name, content = await run_in_threadpool(build, _engine(request), user.tenant_id,
                                                appointment_id, *extra)
        return pdf_response(request, name, content)

    router.add_api_route(path, endpoint, methods=["GET"], name=build.__name__)


_document("/{appointment_id}/prescription/pdf", pdf.prescription)
_document("/{appointment_id}/summary/pdf", pdf.summary)
_document("/{appointment_id}/lab-orders/pdf", pdf.lab_orders)


@router.get("/{appointment_id}/summary")
async def summary_view(appointment_id: str, request: Request, user: User = Depends(CLINICAL)):
    _id(appointment_id)
    asked = request.query_params.getlist("template")
    data = await run_in_threadpool(_summary, request, user, appointment_id,
                                   asked[0] if len(asked) == 1 else None)
    return success(data, "Consultation summary retrieved successfully")


def _summary(request: Request, user: User, appointment_id: str, template) -> dict:
    with _engine(request).connect() as conn:
        return view.summary_view(conn, user, appointment_id, template)


def _retry(request: Request, user: User, appointment_id: str) -> dict:
    engine = _engine(request)
    with engine.connect() as conn:
        found = mapper.find(conn, user.tenant_id, appointment_id)
        assert_branch_allowed(conn, user, found["branchId"])
    meeting = calling.retry_meeting(engine, user, appointment_id)
    with engine.connect() as conn:
        detail = reads.get(conn, user, appointment_id)
    if not detail.get("meeting"):
        detail["meeting"] = meeting
    return detail


@router.post("/{appointment_id}/meeting/retry", status_code=201)
async def retry_meeting(appointment_id: str, request: Request, user: User = Depends(BOOK)):
    _id(appointment_id)
    data = await run_in_threadpool(_retry, request, user, appointment_id)
    return success(data, "Appointment meeting retried successfully")


@router.post("/{appointment_id}/prescription/dosing-suggestion", status_code=201)
async def dosing_suggestion(appointment_id: str, request: Request, user: User = Depends(EMR)):
    dto = check(await read_json(request), ai.DOSING)
    _id(appointment_id)
    data = await run_in_threadpool(ai.suggest_dosing, request, user, appointment_id, dto)
    return success(data, "Dosing suggestion generated successfully")


@router.post("/{appointment_id}/clinical-summary", status_code=201)
async def clinical_summary(appointment_id: str, request: Request, user: User = Depends(SUMMARY)):
    _id(appointment_id)
    data = await run_in_threadpool(ai.clinical_summary, request, user, appointment_id)
    return success(data, "Clinical summary generated successfully")


@router.post("/{appointment_id}/patient-journey/{section}/summary", status_code=201)
async def section_summary(appointment_id: str, section: str, request: Request,
                          user: User = Depends(SECTION)):
    check({"id": appointment_id, "section": section},
          {"id": Field(*uuid_value("id")),
           "section": Field(*one_of("section", ai.SECTIONS))})
    data = await run_in_threadpool(ai.section_summary, request, user, appointment_id, section)
    return success(data, "Section summary generated successfully")


def _audio(path: str, message: str, kind: str) -> None:
    async def endpoint(appointment_id: str, request: Request, user: User = Depends(EMR)):
        _id(appointment_id)
        await run_in_threadpool(ai.prepare_audio, request, user, appointment_id)
        upload = await ai.read_audio(request)
        data = await run_in_threadpool(ai.process_audio, request, user, appointment_id, kind,
                                        upload)
        return success(data, message)

    router.add_api_route(path, endpoint, methods=["POST"], status_code=201, name=path.split("/")[-2])


_audio("/{appointment_id}/ai-prescription/process",
       "Appointment AI prescription audio processed successfully", "prescription")
_audio("/{appointment_id}/ai-intake/process",
       "Appointment AI intake audio processed successfully", "intake")

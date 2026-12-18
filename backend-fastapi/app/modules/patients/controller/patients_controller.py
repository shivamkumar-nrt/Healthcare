"""Patients controller: HTTP routes only. Logic lives in service.py."""

import anyio.from_thread
from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User, is_uuid
from app.core.dto import check
from app.common.filters.errors import bad_request
from app.common.guards.permission_guard import require_permission
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.patients.dto import patients_dto as dto
from app.modules.patients.service import patients_service as service
from app.modules.patients.service import patients_documents_service as documents
from app.modules.patients.service import patients_files_service as files
from app.modules.patients.service import patients_intake_service as intake

SEARCH = require_permission("tenant:patient.registration:search")
CREATE = require_permission("tenant:patient.registration:create")
DOCUMENTS = require_permission("tenant:patient.registration:documents")
EMR = require_permission("tenant:opd.consultation:emr")
EMR_OR_VIEW = require_permission("tenant:opd.consultation:emr", "tenant:opd.consultation:view")

router = APIRouter(prefix="/api/v1/patients", tags=["patients"])


def _id(value: str) -> str:
    """PatientParamsDto's @IsUUID."""
    if not is_uuid(value):
        raise bad_request("Id is not valid.")
    return value


def _buffer(upload):
    """Reads the part only when the service gets to it, from its worker thread."""
    return lambda: anyio.from_thread.run(upload.read)


def _query(request: Request, name: str) -> str | None:
    """NestJS turns a repeated `@Query()` string into its values joined by commas."""
    values = request.query_params.getlist(name)
    return ",".join(values) if values else None


@router.get("")
def list_patients(request: Request, user: User = Depends(SEARCH)):
    rows, meta, links = service.list_patients(
        request.app.state.engine, user.tenant_id, parse_query(request))
    return paginated(rows, meta, links, "Patients retrieved successfully")


@router.get("/family")
def family(request: Request, user: User = Depends(SEARCH)):
    params = request.query_params
    # A repeated parameter arrives as a list, which is then refused as not text.
    query = {k: v[0] if len(v := params.getlist(k)) == 1 else v for k in params}
    phone = check(query, dto.FAMILY_QUERY)["phone"]
    data = service.find_family(request.app.state.engine, user.tenant_id, phone)
    return success(data, "Patients on this number retrieved successfully")


@router.get("/{patient_id}")
def get_patient(patient_id: str, request: Request, user: User = Depends(SEARCH)):
    data = service.build_detail(request.app.state.engine, _id(patient_id), user.tenant_id)
    return success(data, "Patient retrieved successfully")


@router.get("/{patient_id}/documents")
def list_documents(patient_id: str, request: Request, user: User = Depends(DOCUMENTS)):
    data = documents.list_documents(
        request.app.state.engine, user.tenant_id, patient_id, include_canvas=True)
    return success(data, "Patient documents retrieved successfully")


@router.get("/{patient_id}/education-templates")
def education_templates(patient_id: str, request: Request, user: User = Depends(DOCUMENTS)):
    data = documents.education_templates(request.app.state.engine, user.tenant_id, patient_id)
    return success(data, "Patient education templates retrieved successfully")


@router.post("/intake-extraction", status_code=201)
async def intake_extraction(request: Request, user: User = Depends(CREATE)):
    upload = await files.read_file(request)
    # NestJS reads the first 10 MB of a longer form; nothing is stored either way.
    content = await upload.read(truncate=True)
    data = await run_in_threadpool(
        intake.extract, request.app.state.engine, user, upload.mimetype, content)
    return success(data, "Intake form read successfully")


@router.post("/{patient_id}/documents/upload", status_code=201)
async def upload_document(patient_id: str, request: Request, user: User = Depends(DOCUMENTS)):
    upload = await files.read_file(request)
    data = await run_in_threadpool(
        documents.upload_document, request.app.state.engine, user.tenant_id, patient_id, upload,
        _buffer(upload), _query(request, "title"), _query(request, "appointmentId"))
    return success(data, "Patient document uploaded successfully")


@router.get("/{patient_id}/documents/prescriptions")
def prescriptions(patient_id: str, request: Request, user: User = Depends(EMR_OR_VIEW)):
    data = documents.list_documents(
        request.app.state.engine, user.tenant_id, patient_id, kind="EXTERNAL_PRESCRIPTION")
    return success(data, "Patient prescription documents retrieved successfully")


@router.post("/{patient_id}/documents/prescription-upload", status_code=201)
async def upload_prescription(patient_id: str, request: Request, user: User = Depends(EMR)):
    upload = await files.read_file(request)
    data = await run_in_threadpool(
        documents.upload_prescription, request.app.state.engine, user.tenant_id, patient_id,
        upload, _buffer(upload), _query(request, "appointmentId"))
    return success(data, "Prescription uploaded successfully")


@router.post("/{patient_id}/education-canvases", status_code=201)
async def save_canvas(patient_id: str, request: Request, user: User = Depends(DOCUMENTS)):
    upload, raw = await files.read_file_and_field(request, "payload")
    payload = documents.parse_canvas_payload(raw)
    data = await run_in_threadpool(
        documents.save_canvas, request.app.state.engine, user.tenant_id, patient_id, upload,
        _buffer(upload), payload)
    return success(data, "Patient education canvas saved successfully")


@router.patch("/{patient_id}/education-canvases/{document_id}")
async def update_canvas(patient_id: str, document_id: str, request: Request,
                        user: User = Depends(DOCUMENTS)):
    upload, raw = await files.read_file_and_field(request, "payload")
    payload = documents.parse_canvas_payload(raw)
    data = await run_in_threadpool(
        documents.update_canvas, request.app.state.engine, user.tenant_id, patient_id,
        document_id, upload, _buffer(upload), payload)
    return success(data, "Patient education canvas updated successfully")


@router.post("", status_code=201)
async def create_patient(request: Request, user: User = Depends(CREATE)):
    body = check(await read_json(request), dto.PATIENT)
    data = await run_in_threadpool(service.create_patient, request, user, body)
    return success(data, "Patient saved successfully")


@router.patch("/{patient_id}")
async def update_patient(patient_id: str, request: Request, user: User = Depends(CREATE)):
    patient_id = _id(patient_id)
    body = check(await read_json(request), dto.PATIENT)
    data = await run_in_threadpool(service.update_patient, request, user, patient_id, body)
    return success(data, "Patient updated successfully")


@router.patch("/{patient_id}/notes")
async def update_notes(patient_id: str, request: Request, user: User = Depends(EMR)):
    patient_id = _id(patient_id)
    body = check(await read_json(request), dto.NOTES)
    data = await run_in_threadpool(service.update_notes, request, user, patient_id, body["notes"])
    return success(data, "Patient note updated successfully")


@router.patch("/{patient_id}/avatar")
async def update_avatar(patient_id: str, request: Request, user: User = Depends(CREATE)):
    patient_id = _id(patient_id)
    body = check(await read_json(request), dto.AVATAR)
    data = await run_in_threadpool(
        service.update_avatar, request, user, patient_id, body["avatar"])
    return success(data, "Patient photo updated successfully")


@router.patch("/{patient_id}/status")
async def update_status(patient_id: str, request: Request, user: User = Depends(CREATE)):
    patient_id = _id(patient_id)
    body = check(await read_json(request), dto.STATUS)
    data = await run_in_threadpool(
        service.update_status, request, user, patient_id, body["status"])
    return success(data, "Patient status updated successfully")


@router.delete("/{patient_id}")
def delete_patient(patient_id: str, request: Request, user: User = Depends(CREATE)):
    data = service.delete_patient(request, user, _id(patient_id))
    return success(data, "Patient deleted successfully")

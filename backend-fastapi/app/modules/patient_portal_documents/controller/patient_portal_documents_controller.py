"""/api/v1/patient-portal/documents and /lab-reports uploads."""

import re

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile

from app.common.guards.auth import User, is_uuid
from app.common.filters.errors import bad_request
from app.common.interceptors.response import success
from app.modules.patient_portal_auth.service.patient_portal_auth_common_service import patient_only
from app.modules.patient_portal_documents.service import patient_portal_documents_service as service
from app.modules.patients.service import patients_files_service as files

router = APIRouter(prefix="/api/v1/patient-portal", tags=["patient-portal-documents"])


async def _single_file(request: Request, not_multipart: str, no_file: str):
    """Every text field and the last file part, with its bytes."""
    if not request.headers.get("content-type", "").lower().startswith("multipart/"):
        raise bad_request(not_multipart)
    fields, upload = {}, None
    for key, value in (await request.form()).multi_items():
        if isinstance(value, UploadFile):
            upload = files._upload(value)
        else:
            fields[key] = value
    buffer = await upload.read() if upload else b""
    if not buffer:
        raise bad_request(no_file)
    return fields, upload, buffer


def _trimmed(fields: dict, key: str) -> str | None:
    return (fields.get(key) or "").strip() or None


@router.post("/lab-reports", status_code=201)
async def upload_lab_report(request: Request, user: User = Depends(patient_only)):
    fields, upload, buffer = await _single_file(
        request, "Send the report as a file upload.", "Attach the lab report.")
    report_date = _trimmed(fields, "reportDate")
    if report_date and not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", report_date):
        raise bad_request("Report date must be YYYY-MM-DD.")
    lab_name = (_trimmed(fields, "externalLabName") or "")[:160] or None
    data = await run_in_threadpool(
        service.upload_lab_report, request, user, upload, buffer, _trimmed(fields, "tenantId"),
        lab_name, report_date)
    return success(data, "Lab report uploaded; your clinic will review it")


@router.post("/documents", status_code=201)
async def upload_document(request: Request, user: User = Depends(patient_only)):
    fields, upload, buffer = await _single_file(
        request, "Send the document as a file upload.", "Attach the document.")
    title = (_trimmed(fields, "title") or "")[:255] or None
    data = await run_in_threadpool(
        service.upload_document, request, user, upload, buffer, _trimmed(fields, "tenantId"),
        title)
    return success(data, "Document uploaded successfully")


@router.delete("/documents/{document_id}")
def delete_document(document_id: str, request: Request, user: User = Depends(patient_only)):
    if not is_uuid(document_id):
        raise bad_request("Validation failed (uuid is expected)")
    data = service.delete_document(request, user, document_id)
    return success(data, "Document deleted successfully")

"""IPD admission (consent) documents controller: HTTP routes only."""

from urllib.parse import quote

from fastapi import APIRouter, Depends, Request
from fastapi.responses import FileResponse
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.common.filters.errors import bad_request
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import success
from app.modules.ipd_admission_documents.service import ipd_admission_documents_service as service
from app.modules.ipd_beds.service.ipd_beds_common_service import VIEW, uuid_param

READ = require_permission(*VIEW)
UPLOAD = require_permission("tenant:ipd.admission:create", "tenant:ipd.admission:update")
UPDATE = require_permission("tenant:ipd.admission:update")

# The server-wide multipart limit.
_UPLOAD_LIMIT = 10 * 1024 * 1024

router = APIRouter(prefix="/api/v1/ipd/admissions/{admission_id}/consent-documents",
                   tags=["ipd"])


@router.get("")
def list_documents(admission_id: str, request: Request, user: User = Depends(READ)):
    data = service.list_documents(request, user, uuid_param(admission_id))
    return success(data, "Documents retrieved successfully")


@router.post("", status_code=201)
async def upload(admission_id: str, request: Request, user: User = Depends(UPLOAD)):
    admission_id = uuid_param(admission_id)
    # Who may touch the admission is checked before any of the upload is read.
    admission = await run_in_threadpool(service.check_admission, request, user, admission_id)
    if not request.headers.get("content-type", "").lower().startswith("multipart/"):
        raise bad_request("Send the file as multipart/form-data.")
    form = await request.form()
    file, fields = None, {}
    for key, part in form.multi_items():
        if isinstance(part, str):
            fields[key] = None if key in fields else part  # a repeated field has no value
        elif file is None:
            file = part
    if file is None:
        raise bad_request("No file was uploaded.")
    # An upload cut off at the server limit is over the 8 MB limit anyway.
    content = await file.read(_UPLOAD_LIMIT + 1)
    declared = (file.content_type or "text/plain").split(";")[0].strip()
    data = await run_in_threadpool(
        service.upload, request, user, admission, file.filename, declared, content, fields)
    return success(data, "Document uploaded successfully")


@router.get("/{document_id}/file")
def download(admission_id: str, document_id: str, request: Request, user: User = Depends(READ)):
    path, document = service.open_file(
        request, user, uuid_param(admission_id), uuid_param(document_id))
    name = quote(document["originalFileName"], safe="-_.!~*'()")
    # Patient data: never cached, never sniffed, and sandboxed if opened.
    return FileResponse(path, media_type=document["mimeType"], headers={
        "Content-Disposition": f"inline; filename*=UTF-8''{name}",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "private, no-store",
        "Content-Security-Policy": "default-src 'none'; sandbox",
    })


@router.delete("/{document_id}")
def remove(admission_id: str, document_id: str, request: Request, user: User = Depends(UPDATE)):
    service.remove(request, user, uuid_param(admission_id), uuid_param(document_id))
    return success(None, "Document removed")

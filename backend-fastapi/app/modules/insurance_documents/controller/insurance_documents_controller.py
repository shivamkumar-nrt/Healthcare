"""Insurance documents controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile
from starlette.responses import Response

from app.common.guards.auth import User
from app.common.filters.errors import bad_request
from app.core.nest_rules import is_uuid4122
from app.common.guards.permission_guard import require_permission
from app.core.insurance import check_branch_query, id_param, validate
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.insurance_documents.service import insurance_documents_service as service
from app.modules.insurance_documents.dto.insurance_documents_dto import VERIFY
from app.modules.insurance_documents.entity.insurance_documents_entity import DOCUMENT_TYPES, FORM_FIELDS, LINKED
from app.modules.patients.service.patients_files_service import read_file

router = APIRouter(prefix="/api/v1/insurance/documents", tags=["tenant-insurance-documents"])


def _guard(action: str):
    return Depends(require_permission(f"tenant:insurance.document:{action}"))


@router.get("")
def list_rows(request: Request, user: User = _guard("read")):
    check_branch_query(request)
    rows, meta, links = service.list_rows(
        request.app.state.engine, user, request, parse_query(request))
    return paginated(rows, meta, links, "Documents retrieved successfully")


@router.get("/{row_id}")
def get_row(row_id: str, request: Request, user: User = _guard("read")):
    data = service.get(request.app.state.engine, user, id_param(row_id))
    return success(data, "Document retrieved successfully")


async def _fields(request: Request) -> dict:
    """The text fields beside the file; a repeated one counts as missing, as in NestJS."""
    form = await request.form()
    fields = {}
    for name in FORM_FIELDS:
        values = [v for v in form.getlist(name) if not isinstance(v, UploadFile)]
        fields[name] = values[0] if len(values) == 1 else None
    if not all(fields.values()):
        raise bad_request(
            "branchId, entityType, entityId and documentType form fields are required")
    if fields["entityType"] not in LINKED:
        raise bad_request(f"Unsupported entityType: {fields['entityType']}")
    if fields["documentType"] not in DOCUMENT_TYPES:
        raise bad_request(f"Unsupported documentType: {fields['documentType']}")
    if not is_uuid4122(fields["entityId"]):
        raise bad_request("Linked record ID must be a valid ID copied from the record's detail"
                          " view, not free text.")
    return fields


@router.post("", status_code=201)
async def upload(request: Request, user: User = _guard("create")):
    file = await read_file(request)
    fields = await _fields(request)
    data = await file.read()
    result = await run_in_threadpool(
        service.upload, request.app.state.engine, user, request, fields, file.filename,
        file.mimetype, data)
    return success(result, "Document uploaded successfully")


@router.get("/{row_id}/download")
def download(row_id: str, request: Request, user: User = _guard("read")):
    content, name, mime = service.download(request.app.state.engine, user, id_param(row_id))
    return Response(content, headers={
        "content-type": mime, "content-disposition": f'attachment; filename="{name}"'})


@router.post("/{row_id}/verify", status_code=201)
async def verify(row_id: str, request: Request, user: User = _guard("update")):
    body = validate(await read_json(request), VERIFY)
    data = await run_in_threadpool(
        service.verify, request.app.state.engine, user, request, id_param(row_id), body)
    return success(data, "Document verification recorded successfully")


@router.post("/{row_id}/sync-vings", status_code=201)
def sync_vings(row_id: str, request: Request, user: User = _guard("update")):
    data = service.sync_vings(request.app.state.engine, user, request, id_param(row_id))
    return success(data, "Document synced to Vidal VINGS successfully")


@router.delete("/{row_id}")
def remove(row_id: str, request: Request, user: User = _guard("delete")):
    data = service.remove(request.app.state.engine, user, request, id_param(row_id))
    return success(data, "Document deleted successfully")

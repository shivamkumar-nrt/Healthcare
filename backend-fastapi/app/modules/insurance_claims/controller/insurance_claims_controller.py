"""Insurance claim register controller: HTTP routes only. Logic lives in service.py."""

import re
from urllib.parse import quote

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile
from starlette.responses import Response

from app.core import nest_rules
from app.common.guards.auth import User
from app.common.filters.errors import ApiError, bad_request
from app.common.guards.permission_guard import require_permission
from app.core.insurance import id_param, validate
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.insurance_claims.service import insurance_claims_service as service
from app.modules.insurance_claims.dto.insurance_claims_dto import CREATE, FIELDS, INVOICES, LOOKUP, STATUS, transform
from app.modules.insurance_claims.entity.insurance_claims_entity import MAX_DOCUMENT_BYTES

router = APIRouter(prefix="/api/v1/insurance/claims", tags=["tenant-insurance-claim-register"])


def _guard(*actions: str):
    return Depends(require_permission(*(f"tenant:insurance.claims:{a}" for a in actions)))


def _query(request: Request) -> dict:
    params = request.query_params
    found = {k: params.getlist(k) for k in params}
    return {k: v[0] if len(v) == 1 else v for k, v in found.items()}


@router.get("")
def list_rows(request: Request, user: User = _guard("read")):
    rows, meta, links = service.list_rows(
        request.app.state.engine, user, request, parse_query(request))
    return paginated(rows, meta, links, "Insurance claims retrieved successfully")


@router.get("/summary")
def summary(request: Request, user: User = _guard("read")):
    data = service.summary(request.app.state.engine, user, request)
    return success(data, "Insurance claim summary retrieved successfully")


@router.get("/lookups/patients")
def lookup_patients(request: Request, user: User = _guard("create", "update")):
    query = _query(request)
    if isinstance(query.get("search"), str):
        query["search"] = query["search"].strip()
    query = validate(query, LOOKUP, ("limit",))
    data = service.lookup_patients(
        request.app.state.engine, user, query.get("search"), query.get("limit"))
    return success(data, "Patients retrieved successfully")


@router.get("/lookups/doctors")
def lookup_doctors(request: Request, user: User = _guard("create", "update")):
    data = service.lookup_doctors(request.app.state.engine, user)
    return success(data, "Doctors retrieved successfully")


@router.get("/lookups/invoices")
def lookup_invoices(request: Request, user: User = _guard("create", "update")):
    query = validate(_query(request), INVOICES)
    data = service.lookup_invoices(request.app.state.engine, user, query["patientId"])
    return success(data, "Invoices retrieved successfully")


@router.get("/{claim_id}")
def get_claim(claim_id: str, request: Request, user: User = _guard("read")):
    data = service.get(request.app.state.engine, user, request, id_param(claim_id))
    return success(data, "Insurance claim retrieved successfully")


@router.post("", status_code=201)
async def create(request: Request, user: User = _guard("create")):
    body = validate(transform(await read_json(request)), CREATE, ("claimedAmount",))
    data = await run_in_threadpool(service.create, request.app.state.engine, user, request, body)
    return success(data, "Insurance claim created successfully")


@router.patch("/{claim_id}")
async def update(claim_id: str, request: Request, user: User = _guard("update")):
    body = validate(transform(await read_json(request)), FIELDS, ("claimedAmount",))
    data = await run_in_threadpool(
        service.update, request.app.state.engine, user, request, id_param(claim_id), body)
    return success(data, "Insurance claim updated successfully")


@router.patch("/{claim_id}/status")
async def change_status(claim_id: str, request: Request, user: User = _guard("update")):
    body = validate(transform(await read_json(request)), STATUS,
                    ("approvedAmount", "settledAmount"))
    data = await run_in_threadpool(
        service.change_status, request.app.state.engine, user, request, id_param(claim_id), body)
    return success(data, "Insurance claim status updated successfully")


async def _read_upload(request: Request) -> tuple:
    """One file and at most five text fields, as fastify's limits allow."""
    if not request.headers.get("content-type", "").lower().startswith("multipart"):
        raise bad_request("Request is not multipart")
    file, fields, count = None, {}, 0
    for key, part in (await request.form()).multi_items():
        if not isinstance(part, UploadFile):
            count += 1
            if count > 5:
                raise ApiError(500, "Internal server error")
            fields[key] = part
            continue
        if file:  # fastify's own limit error is not an HttpException, so NestJS answers 500
            raise ApiError(500, "Internal server error")
        content = await part.read(MAX_DOCUMENT_BYTES + 1)
        if len(content) > MAX_DOCUMENT_BYTES:
            raise ApiError(413, "The file is too large. The limit is 10 MB.")
        name = re.split(r"[\\/]", part.filename or "")[-1]
        file = (name, (part.content_type or "text/plain").split(";")[0].strip().lower(), content)
    if not file:
        raise bad_request("No file uploaded")
    return (*file, fields.get("documentType"))


@router.post("/{claim_id}/documents", status_code=201)
async def upload_document(claim_id: str, request: Request,
                          user: User = _guard("create", "update")):
    id_param(claim_id)
    name, mimetype, data, document_type = await _read_upload(request)
    result = await run_in_threadpool(
        service.upload_document, request.app.state.engine, user, request, claim_id, name,
        mimetype, data, document_type)
    return success(result, "Document uploaded successfully")


def _ids(claim_id: str, document_id: str) -> None:
    nest_rules.params_dto(documentId=document_id, id=claim_id)


@router.get("/{claim_id}/documents/{document_id}/file")
def download_document(claim_id: str, document_id: str, request: Request,
                      user: User = _guard("read")):
    _ids(claim_id, document_id)
    path, mime, name = service.open_document(
        request.app.state.engine, user, request, claim_id, document_id)
    encoded = quote(name, safe="-_.!~*'()")
    return Response(path.read_bytes(), headers={
        "content-type": mime, "cache-control": "private, no-store",
        "x-content-type-options": "nosniff",
        "content-disposition": f"attachment; filename*=UTF-8''{encoded}"})


@router.delete("/{claim_id}/documents/{document_id}")
def remove_document(claim_id: str, document_id: str, request: Request,
                    user: User = _guard("update")):
    _ids(claim_id, document_id)
    data = service.remove_document(
        request.app.state.engine, user, request, claim_id, document_id)
    return success(data, "Document removed successfully")

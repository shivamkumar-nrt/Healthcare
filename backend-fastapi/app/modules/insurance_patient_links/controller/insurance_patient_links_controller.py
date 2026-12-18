"""Patient insurance links controller: HTTP routes only. Logic lives in service.py."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.core.insurance import check_branch_query, id_param, validate
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.insurance_patient_links.service import insurance_patient_links_service as service
from app.modules.insurance_patient_links.dto.insurance_patient_links_dto import CONSENT, LINK, OTP, SEARCH, match_fields

router = APIRouter(prefix="/api/v1/insurance/patient-links",
                   tags=["tenant-patient-insurance-links"])


def _guard(action: str):
    return Depends(require_permission(f"tenant:insurance.patient-link:{action}"))


@router.get("")
def list_links(request: Request, user: User = _guard("read")):
    check_branch_query(request)
    rows, meta, links = service.list_links(
        request.app.state.engine, user, request, parse_query(request))
    return paginated(rows, meta, links, "Patient insurance links retrieved successfully")


@router.get("/{row_id}")
def get_link(row_id: str, request: Request, user: User = _guard("read")):
    data = service.get_link(request.app.state.engine, user, id_param(row_id))
    return success(data, "Patient insurance link retrieved successfully")


@router.post("", status_code=201)
async def create_link(request: Request, user: User = _guard("create")):
    body = validate(await read_json(request), LINK)
    data = await run_in_threadpool(
        service.create_link, request.app.state.engine, user, request, body)
    return success(data, "Patient insurance link created successfully")


@router.put("/{row_id}")
async def update_link(row_id: str, request: Request, user: User = _guard("update")):
    body = validate(await read_json(request), LINK)
    data = await run_in_threadpool(
        service.update_link, request.app.state.engine, user, request, id_param(row_id), body)
    return success(data, "Patient insurance link updated successfully")


@router.delete("/{row_id}")
def delete_link(row_id: str, request: Request, user: User = _guard("delete")):
    data = service.delete_link(request.app.state.engine, user, request, id_param(row_id))
    return success(data, "Patient insurance link deleted successfully")


@router.post("/{row_id}/verify-eligibility", status_code=201)
def verify_eligibility(row_id: str, request: Request, user: User = _guard("update")):
    data = service.verify(request.app.state.engine, user, request, id_param(row_id), False)
    return success(data, "Eligibility check completed")


@router.post("/{row_id}/auto-verify-eligibility", status_code=201)
def auto_verify_eligibility(row_id: str, request: Request, user: User = _guard("update")):
    data = service.verify(request.app.state.engine, user, request, id_param(row_id), True)
    return success(data, "Eligibility check completed")


@router.post("/pmjay/search-beneficiary", status_code=201)
async def search_beneficiary(request: Request, user: User = _guard("read")):
    body = validate(await read_json(request), SEARCH)
    data = await run_in_threadpool(
        service.search_beneficiary, request.app.state.engine, user, body)
    return success(data, "PM-JAY beneficiary search completed")


@router.post("/pmjay/match-patient", status_code=201)
async def match_patient(request: Request, user: User = _guard("read")):
    raw = await read_json(request)
    absent = not isinstance(raw, dict) or "beneficiary" not in raw
    body = validate(raw, match_fields(absent))
    data = await run_in_threadpool(service.match_patient, request.app.state.engine, user, body)
    return success(data, "PM-JAY patient match completed")


@router.post("/{row_id}/pmjay/consent", status_code=201)
async def record_consent(row_id: str, request: Request, user: User = _guard("update")):
    body = validate(await read_json(request), CONSENT)
    data = await run_in_threadpool(
        service.record_consent, request.app.state.engine, user, request, id_param(row_id), body)
    return success(data, "PM-JAY consent recorded")


@router.post("/{row_id}/pmjay/ekyc/send-otp", status_code=201)
def send_otp(row_id: str, request: Request, user: User = _guard("update")):
    data = service.send_otp(request.app.state.engine, user, request, id_param(row_id))
    return success(data, "e-KYC OTP generated")


@router.post("/{row_id}/pmjay/ekyc/verify-otp", status_code=201)
async def verify_otp(row_id: str, request: Request, user: User = _guard("update")):
    body = validate(await read_json(request), OTP)
    data = await run_in_threadpool(
        service.verify_otp, request.app.state.engine, user, request, id_param(row_id), body)
    return success(data, "e-KYC verified")

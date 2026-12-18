"""Quotation controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import dto
from app.common.guards.auth import User
from app.common.filters.errors import bad_request
from app.common.guards.permission_guard import require_permission
from app.core.nest_rules import parse_uuid_pipe
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.quotation.service import quotation_service as service
from app.modules.quotation.dto.quotation_dto import QUOTATION, SHARE

PLAN = require_permission("tenant:clinical.emr:treatment-plan")
APPROVE = require_permission("tenant:opd.consultation:emr")
CONVERT = require_permission("tenant:procedure.packages:create")


def _tenant(user: User) -> User:
    if not user.tenant_id:
        raise bad_request("Authenticated user does not belong to a tenant.")
    return user


router = APIRouter(prefix="/api/v1/quotations", tags=["quotations"])


@router.get("")
def list_quotations(request: Request, user: User = Depends(PLAN)):
    values = request.query_params.getlist("patientId")
    if len(values) != 1:
        raise bad_request("The value passed as UUID is not a string")
    patient_id = parse_uuid_pipe(values[0])
    data = service.list_for_patient(request.app.state.engine, _tenant(user), patient_id)
    return success(data, "Quotations retrieved successfully")


@router.get("/{quotation_id}")
def get_quotation(quotation_id: str, request: Request, user: User = Depends(PLAN)):
    data = service.get_by_id(
        request.app.state.engine, _tenant(user), parse_uuid_pipe(quotation_id))
    return success(data, "Quotation retrieved successfully")


@router.post("", status_code=201)
async def create_quotation(request: Request, user: User = Depends(PLAN)):
    body = dto.check(await read_json(request), QUOTATION)
    data = await run_in_threadpool(
        service.create, request.app.state.engine, _tenant(user), body)
    return success(data, "Quotation created successfully")


@router.post("/{quotation_id}/approve", status_code=201)
def approve_quotation(quotation_id: str, request: Request, user: User = Depends(APPROVE)):
    data = service.approve(
        request.app.state.engine, _tenant(user), parse_uuid_pipe(quotation_id))
    return success(data, "Quotation approved successfully")


@router.post("/{quotation_id}/share", status_code=201)
async def share_quotation(quotation_id: str, request: Request, user: User = Depends(PLAN)):
    # The body's faults are reported ahead of the id's.
    body = dto.check(await read_json(request), SHARE)
    parse_uuid_pipe(quotation_id)
    data = await run_in_threadpool(
        service.share, request.app.state.engine, _tenant(user), quotation_id, body["channel"])
    return success(data, "Quotation shared successfully")


@router.post("/{quotation_id}/accept", status_code=201)
def accept_quotation(quotation_id: str, request: Request, user: User = Depends(PLAN)):
    data = service.accept(
        request.app.state.engine, _tenant(user), parse_uuid_pipe(quotation_id))
    return success(data, "Quotation accepted successfully")


@router.post("/{quotation_id}/convert-to-package", status_code=201)
def convert_quotation(quotation_id: str, request: Request, user: User = Depends(CONVERT)):
    data = service.convert_to_package(
        request.app.state.engine, _tenant(user), parse_uuid_pipe(quotation_id))
    return success(data, "Quotation converted to packages successfully")

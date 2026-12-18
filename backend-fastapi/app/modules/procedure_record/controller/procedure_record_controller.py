"""Procedure record controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import dto
from app.common.guards.auth import User, is_uuid
from app.common.filters.errors import ApiError, bad_request
from app.common.guards.permission_guard import require_permission
from app.common.guards.permissions import assert_permission
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.procedure_record.dto import procedure_record_s_dto as dtos
from app.modules.procedure_record.service import procedure_record_service as service
from app.modules.procedure_record.service import procedure_record_detail_service as detail

router = APIRouter(prefix="/api/v1/procedure-records", tags=["tenant-procedure-record"])


def _may(action: str):
    return require_permission(f"tenant:procedure.workflow:{action}")


def _id(value: str | None) -> str:
    """ParseUUIDPipe."""
    if not is_uuid(value):
        raise bad_request("Validation failed (uuid is expected)")
    return value


def _query(request: Request) -> dict:
    """The query string as Nest sees it: a repeated key is a list."""
    params = request.query_params
    return {k: v if len(v := params.getlist(k)) > 1 else v[0] for k in params.keys()}


def _step_permissions(request: Request, user: User, body: dict) -> dict:
    """Saving needs the record step; without the consultation step its fields are left alone."""
    with request.app.state.engine.connect() as conn:
        def check(key):
            assert_permission(conn, user.id, user.type, key, user.tenant_id)

        check("tenant:procedure.record:record")
        try:
            check("tenant:procedure.record:consultation")
        except ApiError:
            return {k: v for k, v in body.items() if k not in dtos.CONSULTATION_STEP_FIELDS}
    return body


@router.get("")
def list_records(request: Request, user: User = Depends(_may("read"))):
    values = request.query_params.getlist("patientId")
    if not values:
        raise bad_request("The value passed as UUID is not a string")
    patient_id = _id(values[0] if len(values) == 1 else None)
    data = service.list_for_patient(request.app.state.engine, user, patient_id)
    return success(data, "Procedure records retrieved successfully")


@router.get("/booking-context")
def booking_context(request: Request, user: User = Depends(_may("read"))):
    query = dto.check(_query(request), dtos.BOOKING_CONTEXT)
    data = service.booking_context(request, user, query)
    return success(data, "Procedure booking retrieved successfully")


@router.get("/case-summaries")
def case_summaries(request: Request, user: User = Depends(_may("read"))):
    query = _query(request)
    if "caseIds" in query:
        value = query["caseIds"]
        joined = ",".join(value) if isinstance(value, list) else value
        query["caseIds"] = [part.strip() for part in joined.split(",") if part.strip()]
    dto.check(query, dtos.CASE_SUMMARIES)
    data = detail.case_summaries(request.app.state.engine, request, user, query["caseIds"])
    return success(data, "Procedure summaries retrieved successfully")


@router.get("/by-case/{case_id}")
def get_by_case(case_id: str, request: Request, user: User = Depends(_may("read"))):
    data = detail.by_case(request, user, _id(case_id))
    return success(data, "Procedure detail retrieved successfully")


@router.get("/{record_id}")
def get_record(record_id: str, request: Request, user: User = Depends(_may("read"))):
    data = service.get(request.app.state.engine, user, _id(record_id))
    return success(data, "Procedure record retrieved successfully")


def _write(request: Request, user: User, body: dict, handler, *args) -> dict:
    return handler(request, user, *args, _step_permissions(request, user, body))


@router.post("", status_code=201)
async def create_record(request: Request, user: User = Depends(_may("create"))):
    body = dto.check(await read_json(request), dtos.CREATE)
    data = await run_in_threadpool(_write, request, user, body, service.create)
    return success(data, "Procedure record created successfully")


@router.patch("/{record_id}")
async def update_record(record_id: str, request: Request, user: User = Depends(_may("update"))):
    body = dto.check(await read_json(request), dtos.UPDATE)
    _id(record_id)
    data = await run_in_threadpool(_write, request, user, body, service.update, record_id)
    return success(data, "Procedure record updated successfully")


def _sign(path: str, action: str, handler) -> None:
    def endpoint(record_id: str, request: Request, user: User = Depends(_may(action))):
        return success(handler(request, user, _id(record_id)), "Signed off")

    router.add_api_route(f"/{{record_id}}/sign/{path}", endpoint, methods=["POST"],
                         status_code=201, name=handler.__name__)


_sign("therapist", "therapist-sign-off", service.sign_therapist)
_sign("floor-manager", "floor-sign-off", service.sign_floor_manager)


@router.post("/{record_id}/sign/doctor", status_code=201)
async def sign_doctor(record_id: str, request: Request,
                      user: User = Depends(require_permission("tenant:opd.consultation:emr"))):
    body = dto.check(await read_json(request), dtos.SIGN_DOCTOR)
    _id(record_id)
    data = await run_in_threadpool(service.sign_doctor, request, user, record_id,
                                   body["decision"])
    return success(data, "Signed off")


@router.post("/{record_id}/amend", status_code=201)
async def amend_record(record_id: str, request: Request, user: User = Depends(_may("update"))):
    body = dto.check(await read_json(request), dtos.AMEND)
    _id(record_id)
    data = await run_in_threadpool(service.amend, request, user, record_id, body["summary"])
    return success(data, "Amendment recorded successfully")

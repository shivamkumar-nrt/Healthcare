"""PatientJourneyController: /patients/{id}/journey. HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.guards.auth import User, is_uuid
from app.core.dto import check
from app.common.filters.errors import bad_request
from app.common.guards.permission_guard import require_permission
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.patient_journey.dto import patient_journey_dto as dto
from app.modules.patient_journey.service import patient_journey_ai_service as ai
from app.modules.patient_journey.service import patient_journey_care_service as care
from app.modules.patient_journey.service import patient_journey_common_service as common
from app.modules.patient_journey.service import patient_journey_journey_service as journey
from app.modules.patient_journey.service import patient_journey_plans_service as plans

SEARCH = require_permission("tenant:patient.registration:search")
CONSENT = require_permission("tenant:patient.registration:create")
BILLING = require_permission("tenant:finance.billing:invoice")
EMR = require_permission("tenant:opd.consultation:emr")
LOG = require_permission("tenant:call_center:create")
ESCALATE = require_permission("tenant:call_center:update")
PLAN_READ = require_permission("tenant:patient.advised-plan:read")
PLAN_CREATE = require_permission("tenant:patient.advised-plan:create")
PLAN_UPDATE = require_permission("tenant:patient.advised-plan:update")
PLAN_DELETE = require_permission("tenant:patient.advised-plan:delete")
PLAN_CONVERT = require_permission("tenant:patient.advised-plan:convert")

router = APIRouter(prefix="/api/v1/patients/{patient_id}/journey", tags=["patient-journey"])


def _params(**values: str) -> None:
    """The params DTOs' @IsUUID, in the order class-validator reports the fields."""
    wording = {"id": "Id is not valid.",
               "communicationId": "Communication is not a valid selection.",
               "planId": "Plan is not a valid selection."}
    wrong = [wording[k] for k, v in values.items() if not is_uuid(v)]
    if wrong:
        raise bad_request(" ".join(wrong))


def _patient(request: Request, patient_id: str, user: User) -> None:
    with request.app.state.engine.connect() as conn:
        common.patient_or_404(conn, patient_id, user.tenant_id)


@router.get("")
def get_journey(patient_id: str, request: Request, user: User = Depends(SEARCH)):
    _params(id=patient_id)
    with request.app.state.engine.connect() as conn:
        billing = journey.can_view_billing(conn, user)
        data = journey.assemble(conn, patient_id, user.tenant_id, billing)
    return success(data, "Patient journey retrieved successfully")


@router.get("/billing")
def get_ledger(patient_id: str, request: Request, user: User = Depends(BILLING)):
    _params(id=patient_id)
    params = request.query_params
    query = {k: v[0] if len(v := params.getlist(k)) == 1 else v for k in params}
    fields = {"section": dto.Field(
        (lambda v: v in dto.LEDGER_SECTIONS, "section must be one of the following values: "),
        optional=True)}
    section = check(query, fields).get("section")
    with request.app.state.engine.connect() as conn:
        data = care.ledger(conn, patient_id, user, section)
    return success(data, "Billing ledger retrieved successfully")


@router.post("/history/regenerate", status_code=201)
def regenerate(patient_id: str, request: Request, user: User = Depends(EMR)):
    _params(id=patient_id)
    data = ai.regenerate(request.app.state.engine, user, patient_id,
                         request.headers.get("x-request-id"))
    return success(data, "Patient history regenerated successfully")


@router.patch("/consent")
async def update_consent(patient_id: str, request: Request, user: User = Depends(CONSENT)):
    body = await read_json(request)

    def run():
        _params(id=patient_id)
        values = check(body, dto.CONSENT)
        with request.app.state.engine.begin() as conn:
            return care.update_consent(conn, patient_id, user, values)

    return success(await run_in_threadpool(run), "Consent updated successfully")


@router.get("/message-templates")
def list_templates(patient_id: str, request: Request, user: User = Depends(SEARCH)):
    _params(id=patient_id)
    with request.app.state.engine.connect() as conn:
        data = care.templates(conn, patient_id, user.tenant_id)
    return success(data, "Message templates retrieved successfully")


@router.post("/communications", status_code=201)
async def log_communication(patient_id: str, request: Request, user: User = Depends(LOG)):
    body = await read_json(request)

    def run():
        _params(id=patient_id)
        values = check(body, dto.COMMUNICATION)
        with request.app.state.engine.begin() as conn:
            return care.log_communication(conn, patient_id, user, values)

    return success(await run_in_threadpool(run), "Communication recorded successfully")


@router.post("/communications/{communication_id}/escalations", status_code=201)
async def add_escalation(patient_id: str, communication_id: str, request: Request,
                         user: User = Depends(ESCALATE)):
    body = await read_json(request)

    def run():
        _params(communicationId=communication_id, id=patient_id)
        values = check(body, dto.ESCALATION)
        _patient(request, patient_id, user)
        with request.app.state.engine.begin() as conn:
            return care.add_escalation(conn, patient_id, communication_id, user, values)

    return success(await run_in_threadpool(run), "Escalation recorded successfully")


@router.get("/advised-plans")
def list_plans(patient_id: str, request: Request, user: User = Depends(PLAN_READ)):
    _params(id=patient_id)
    with request.app.state.engine.connect() as conn:
        common.patient_or_404(conn, patient_id, user.tenant_id)
        data = plans.list_plans(conn, patient_id, user.tenant_id)
    return success(data, "Advised plans retrieved successfully")


@router.post("/advised-plans", status_code=201)
async def create_plan(patient_id: str, request: Request, user: User = Depends(PLAN_CREATE)):
    body = await read_json(request)

    def run():
        _params(id=patient_id)
        values = check(dto.plan_body(body), dto.PLAN)
        _patient(request, patient_id, user)
        return plans.create(request.app.state.engine, patient_id, user, values)

    return success(await run_in_threadpool(run), "Advised plan created successfully")


@router.put("/advised-plans/{plan_id}")
async def revise_plan(patient_id: str, plan_id: str, request: Request,
                      user: User = Depends(PLAN_UPDATE)):
    body = await read_json(request)

    def run():
        _params(id=patient_id, planId=plan_id)
        values = check(dto.plan_body(body), dto.REVISION)
        _patient(request, patient_id, user)
        return plans.revise(request.app.state.engine, patient_id, plan_id, user, values)

    return success(await run_in_threadpool(run), "Advised plan revised successfully")


@router.delete("/advised-plans/{plan_id}")
async def withdraw_plan(patient_id: str, plan_id: str, request: Request,
                        user: User = Depends(PLAN_DELETE)):
    body = await read_json(request)

    def run():
        _params(id=patient_id, planId=plan_id)
        values = check(body, dto.WITHDRAWAL)
        _patient(request, patient_id, user)
        return plans.withdraw(
            request.app.state.engine, patient_id, plan_id, user, values["reason"])

    return success(await run_in_threadpool(run), "Advised plan withdrawn successfully")


@router.post("/advised-plans/{plan_id}/approve", status_code=201)
def approve_plan(patient_id: str, plan_id: str, request: Request,
                 user: User = Depends(PLAN_UPDATE)):
    _params(id=patient_id, planId=plan_id)
    _patient(request, patient_id, user)
    data = plans.approve(request.app.state.engine, patient_id, plan_id, user)
    return success(data, "Advised plan approved successfully")


@router.post("/advised-plans/{plan_id}/convert", status_code=201)
async def convert_plan(patient_id: str, plan_id: str, request: Request,
                       user: User = Depends(PLAN_CONVERT)):
    body = await read_json(request)

    def run():
        _params(id=patient_id, planId=plan_id)
        values = check(dto.numeric(body, ("amountNow",)), dto.CONVERSION)
        _patient(request, patient_id, user)
        return plans.convert(request.app.state.engine, patient_id, plan_id, user, values,
                             request.headers.get("x-active-branch-id"))

    return success(await run_in_threadpool(run), "Advised plan converted successfully")


@router.post("/diagnoses", status_code=201)
async def record_assessment(patient_id: str, request: Request, user: User = Depends(EMR)):
    body = await read_json(request)

    def run():
        _params(id=patient_id)
        values = check(body, dto.ASSESSMENT)
        with request.app.state.engine.begin() as conn:
            return care.record_assessment(conn, patient_id, user, values)

    return success(await run_in_threadpool(run), "Diagnosis assessment recorded successfully")

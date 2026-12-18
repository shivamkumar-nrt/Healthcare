"""Insurance pre- and discharge authorisation controller: HTTP routes only."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import nest_rules
from app.common.guards.auth import User
from app.common.filters.errors import bad_request
from app.common.guards.permission_guard import require_permission
from app.core.insurance import check_branch_query, id_param, validate
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.insurance_authorizations.dto.insurance_authorizations_dto import (
    CANCEL,
    DECIDE,
    DISCHARGE,
    ENHANCE,
    PRE_AUTH,
    RESPOND,
)
from app.modules.insurance_authorizations.service.insurance_authorizations_service import discharge, preauth

router = APIRouter(prefix="/api/v1/insurance", tags=["tenant-insurance-authorizations"])

def _register(module, path: str, permission: str, noun: str, plural: str, fields: dict) -> None:
    """The routes pre- and discharge authorisations share."""
    def guard(action: str):
        return Depends(require_permission(f"tenant:insurance.{permission}:{action}"))

    base = f"/{path}"
    one = f"{base}/{{row_id}}"

    def list_rows(request: Request, user: User = guard("read")):
        check_branch_query(request)
        rows, meta, links = module.list_rows(
            request.app.state.engine, user, request, parse_query(request))
        return paginated(rows, meta, links, f"{plural} retrieved successfully")

    def get_row(row_id: str, request: Request, user: User = guard("read")):
        data = module.flow.get(request.app.state.engine, user, id_param(row_id))
        return success(data, f"{noun} retrieved successfully")

    def history(row_id: str, request: Request, user: User = guard("read")):
        data = module.flow.history(request.app.state.engine, user, id_param(row_id))
        return success(data, f"{noun} history retrieved successfully")

    async def create(request: Request, user: User = guard("create")):
        body = validate(await read_json(request), fields, ("requestedAmount",))
        data = await run_in_threadpool(
            module.create, request.app.state.engine, user, request, body)
        return success(data, f"{noun} created successfully")

    async def update(row_id: str, request: Request, user: User = guard("update")):
        body = validate(await read_json(request), fields, ("requestedAmount",))
        data = await run_in_threadpool(
            module.update, request.app.state.engine, user, request, id_param(row_id), body)
        return success(data, f"{noun} updated successfully")

    def remove(row_id: str, request: Request, user: User = guard("delete")):
        data = module.remove(request.app.state.engine, user, request, id_param(row_id))
        return success(data, f"{noun} deleted successfully")

    def submit(row_id: str, request: Request, user: User = guard("update")):
        data = module.submit(request.app.state.engine, user, request, id_param(row_id))
        return success(data, f"{noun} submitted successfully")

    async def decide(row_id: str, request: Request, user: User = guard("update")):
        body = validate(await read_json(request), DECIDE, ("approvedAmount",))
        data = await run_in_threadpool(
            module.decide, request.app.state.engine, user, request, id_param(row_id), body)
        return success(data, f"{noun} decision recorded successfully")

    async def respond(row_id: str, request: Request, user: User = guard("update")):
        body = validate(await read_json(request), RESPOND)
        data = await run_in_threadpool(
            module.respond_to_query, request.app.state.engine, user, request, id_param(row_id),
            body)
        return success(data, "Query response recorded successfully")

    router.add_api_route(base, list_rows, methods=["GET"])
    router.add_api_route(one, get_row, methods=["GET"])
    router.add_api_route(f"{one}/history", history, methods=["GET"])
    router.add_api_route(base, create, methods=["POST"], status_code=201)
    router.add_api_route(one, update, methods=["PUT"])
    router.add_api_route(one, remove, methods=["DELETE"])
    router.add_api_route(f"{one}/submit", submit, methods=["POST"], status_code=201)
    router.add_api_route(f"{one}/decide", decide, methods=["POST"], status_code=201)
    router.add_api_route(f"{one}/respond-query", respond, methods=["POST"], status_code=201)


def _guard(feature: str, action: str):
    return Depends(require_permission(f"tenant:insurance.{feature}:{action}"))


# Registered before /discharge-authorizations/{row_id}, which would otherwise take it.
@router.get("/discharge-authorizations/invoices")
def patient_invoices(request: Request,
                     user: User = _guard("discharge-authorization", "read")):
    found = request.query_params.getlist("patientInsuranceLinkId")
    if not found:
        raise bad_request("The value passed as UUID is not a string")
    link_id = nest_rules.parse_uuid_pipe(",".join(found))
    data = discharge.patient_invoices(request.app.state.engine, user, link_id)
    return success(data, "Invoices retrieved successfully")


_register(preauth, "pre-authorizations", "pre-authorization", "Pre-authorization",
          "Pre-authorizations", PRE_AUTH)
_register(discharge, "discharge-authorizations", "discharge-authorization",
          "Discharge authorization", "Discharge authorizations", DISCHARGE)


@router.post("/pre-authorizations/{row_id}/enhance", status_code=201)
async def enhance(row_id: str, request: Request,
                  user: User = _guard("pre-authorization", "update")):
    body = validate(await read_json(request), ENHANCE, ("additionalAmount",))
    data = await run_in_threadpool(
        preauth.enhance, request.app.state.engine, user, request, id_param(row_id), body)
    return success(data, "Pre-authorization enhancement submitted successfully")


@router.post("/pre-authorizations/{row_id}/sync-status", status_code=201)
def sync_status(row_id: str, request: Request,
                user: User = _guard("pre-authorization", "update")):
    data = preauth.sync_status(request.app.state.engine, user, request, id_param(row_id))
    return success(data, "Pre-authorization status synchronized successfully")


@router.post("/pre-authorizations/{row_id}/cancel", status_code=201)
async def cancel_pre_auth(row_id: str, request: Request,
                          user: User = _guard("pre-authorization", "update")):
    body = validate(await read_json(request), CANCEL)
    data = await run_in_threadpool(
        preauth.cancel, request.app.state.engine, user, request, id_param(row_id),
        body.get("reason"))
    return success(data, "Pre-authorization cancelled successfully")


@router.post("/discharge-authorizations/{row_id}/cancel", status_code=201)
def cancel_discharge(row_id: str, request: Request,
                     user: User = _guard("discharge-authorization", "update")):
    data = discharge.cancel(request.app.state.engine, user, request, id_param(row_id))
    return success(data, "Discharge authorization cancelled successfully")

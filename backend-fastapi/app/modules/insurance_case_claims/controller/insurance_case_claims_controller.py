"""Claims desk controller: HTTP routes only. Logic lives in the service modules."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core import nest_rules
from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.core.insurance import check_branch_query, id_param, validate
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.insurance_case_claims.service import insurance_case_claims_cashless_service as cashless
from app.modules.insurance_case_claims.service import insurance_case_claims_reimbursement_service as reimbursement
from app.modules.insurance_case_claims.dto.insurance_case_claims_dto import CASHLESS, DECIDE, REIMBURSEMENT, SETTLE

router = APIRouter(prefix="/api/v1/insurance", tags=["tenant-insurance-claims-desk"])


def _guard(feature: str, action: str):
    return Depends(require_permission(f"tenant:insurance.{feature}:{action}"))


def _register(module, path: str, feature: str, noun: str, plural: str, fields: dict,
              numeric: tuple) -> None:
    """The routes cashless and reimbursement claims share."""
    base = f"/{path}"
    one = f"{base}/{{row_id}}"

    def list_rows(request: Request, user: User = _guard(feature, "read")):
        check_branch_query(request)
        rows, meta, links = module.list_rows(
            request.app.state.engine, user, request, parse_query(request))
        return paginated(rows, meta, links, f"{plural} retrieved successfully")

    def get_row(row_id: str, request: Request, user: User = _guard(feature, "read")):
        data = module.flow.get(request.app.state.engine, user, id_param(row_id))
        return success(data, f"{noun} retrieved successfully")

    def history(row_id: str, request: Request, user: User = _guard(feature, "read")):
        data = module.flow.history(request.app.state.engine, user, id_param(row_id))
        return success(data, f"{noun} history retrieved successfully")

    async def create(request: Request, user: User = _guard(feature, "create")):
        body = validate(await read_json(request), fields, numeric)
        data = await run_in_threadpool(
            module.create, request.app.state.engine, user, request, body)
        return success(data, f"{noun} created successfully")

    async def update(row_id: str, request: Request, user: User = _guard(feature, "update")):
        body = validate(await read_json(request), fields, numeric)
        data = await run_in_threadpool(
            module.update, request.app.state.engine, user, request, id_param(row_id), body)
        return success(data, f"{noun} updated successfully")

    def remove(row_id: str, request: Request, user: User = _guard(feature, "delete")):
        data = module.remove(request.app.state.engine, user, request, id_param(row_id))
        return success(data, f"{noun} deleted successfully")

    def submit(row_id: str, request: Request, user: User = _guard(feature, "update")):
        data = module.submit(request.app.state.engine, user, request, id_param(row_id))
        return success(data, f"{noun} submitted successfully")

    async def decide(row_id: str, request: Request, user: User = _guard(feature, "update")):
        body = validate(await read_json(request), DECIDE, ("approvedAmount",))
        data = await run_in_threadpool(
            module.decide, request.app.state.engine, user, request, id_param(row_id), body)
        return success(data, f"{noun} decision recorded successfully")

    async def settle(row_id: str, request: Request, user: User = _guard(feature, "update")):
        body = validate(await read_json(request), SETTLE, ("settledAmount",))
        data = await run_in_threadpool(
            module.settle, request.app.state.engine, user, request, id_param(row_id), body)
        return success(data, f"{noun} settled successfully")

    def cancel(row_id: str, request: Request, user: User = _guard(feature, "update")):
        data = module.cancel(request.app.state.engine, user, request, id_param(row_id))
        return success(data, f"{noun} cancelled successfully")

    router.add_api_route(base, list_rows, methods=["GET"])
    router.add_api_route(one, get_row, methods=["GET"])
    router.add_api_route(f"{one}/history", history, methods=["GET"])
    router.add_api_route(base, create, methods=["POST"], status_code=201)
    router.add_api_route(one, update, methods=["PUT"])
    router.add_api_route(one, remove, methods=["DELETE"])
    for name, handler in (("submit", submit), ("decide", decide), ("settle", settle),
                          ("cancel", cancel)):
        router.add_api_route(f"{one}/{name}", handler, methods=["POST"], status_code=201)


_register(cashless, "cashless-claims", "cashless-claim", "Cashless claim", "Cashless claims",
          CASHLESS, ("requestedAmount",))
_register(reimbursement, "reimbursement-claims", "reimbursement-claim", "Reimbursement claim",
          "Reimbursement claims", REIMBURSEMENT, ("billAmount", "claimedAmount"))


@router.post("/cashless-claims/{row_id}/sync-status", status_code=201)
def sync_status(row_id: str, request: Request,
                user: User = _guard("cashless-claim", "update")):
    data = cashless.sync_status(request.app.state.engine, user, request, id_param(row_id))
    return success(data, "Cashless claim status synchronized successfully")


@router.post("/cashless-claims/from-discharge-auth/{discharge_id}", status_code=201)
def from_discharge(discharge_id: str, request: Request,
                   user: User = _guard("cashless-claim", "create")):
    data = cashless.from_discharge(
        request.app.state.engine, user, request, nest_rules.parse_uuid_pipe(discharge_id))
    return success(data, "Cashless claim generated from discharge authorization successfully")

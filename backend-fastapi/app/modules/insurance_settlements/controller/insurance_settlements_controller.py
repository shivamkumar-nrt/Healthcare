from fastapi import APIRouter, Depends, Request, Response
from starlette.concurrency import run_in_threadpool

from app.core import nest_rules
from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.core.insurance import check_branch_query, id_param, validate
from app.common.pipes.pagination import parse_query
from app.common.interceptors.response import paginated, success
from app.common.pipes.validation import read_json
from app.modules.insurance_settlements.service import insurance_settlements_reconciliations_service as reconciliations
from app.modules.insurance_settlements.service import insurance_settlements_settlements_service as settlements
from app.modules.insurance_settlements.service import insurance_settlements_statement_service as statement
from app.modules.insurance_settlements.dto.insurance_settlements_dto import (
    PROCESS, RECONCILE, RECONCILIATION, REMARKS, SETTLE, SETTLEMENT,
)

router = APIRouter(prefix="/api/v1/insurance", tags=["tenant-claim-settlements"])


def _guard(feature: str, action: str):
    return Depends(require_permission(f"tenant:insurance.{feature}:{action}"))


def _post(path: str, feature: str, action: str, service, fields: dict, numeric: tuple,
          message: str, **options) -> None:
    """POST {path}: a validated body handed to `service` with the id."""
    async def route(row_id: str, request: Request, user: User = _guard(feature, action)):
        body = validate(await read_json(request), fields, numeric)
        data = await run_in_threadpool(
            service, request.app.state.engine, user, request, id_param(row_id), body)
        return success(data, message)

    router.add_api_route(path, route, methods=[options.get("method", "POST")],
                         status_code=options.get("status", 201))


def _crud(module, path: str, feature: str, noun: str, plural: str, fields: dict,
          numeric: tuple) -> None:
    base, one = f"/{path}", f"/{path}/{{row_id}}"

    def list_rows(request: Request, user: User = _guard(feature, "read")):
        check_branch_query(request)
        rows, meta, links = module.list_rows(
            request.app.state.engine, user, request, parse_query(request))
        return paginated(rows, meta, links, f"{plural} retrieved successfully")

    def get_row(row_id: str, request: Request, user: User = _guard(feature, "read")):
        data = module.get(request.app.state.engine, user, id_param(row_id))
        return success(data, f"{noun} retrieved successfully")

    async def create(request: Request, user: User = _guard(feature, "create")):
        body = validate(await read_json(request), fields, numeric)
        data = await run_in_threadpool(
            module.create, request.app.state.engine, user, request, body)
        return success(data, f"{noun} created successfully")

    def remove(row_id: str, request: Request, user: User = _guard(feature, "delete")):
        data = module.remove(request.app.state.engine, user, request, id_param(row_id))
        return success(data, f"{noun} deleted successfully")

    router.add_api_route(base, list_rows, methods=["GET"])
    router.add_api_route(one, get_row, methods=["GET"])
    router.add_api_route(base, create, methods=["POST"], status_code=201)
    router.add_api_route(one, remove, methods=["DELETE"])


_crud(settlements, "settlements", "settlement", "Settlement", "Settlements", SETTLEMENT,
      ("claimedAmount",))
_crud(reconciliations, "reconciliations", "reconciliation", "Reconciliation record",
      "Reconciliation records", RECONCILIATION, ())

_post("/settlements/{row_id}", "settlement", "update", settlements.update, SETTLEMENT,
      ("claimedAmount",), "Settlement updated successfully", method="PUT", status=200)
_post("/settlements/{row_id}/process", "settlement", "update", settlements.process, PROCESS,
      ("approvedAmount", "deductions"), "Settlement moved to processing")
_post("/settlements/{row_id}/settle", "settlement", "update", settlements.settle, SETTLE,
      ("settledAmount",), "Settlement recorded successfully")
_post("/settlements/{row_id}/mark-failed", "settlement", "update", settlements.mark_failed,
      REMARKS, (), "Settlement marked failed")
_post("/settlements/{row_id}/dispute", "settlement", "update", settlements.dispute, REMARKS,
      (), "Settlement disputed")
_post("/reconciliations/{row_id}/reconcile", "reconciliation", "update",
      reconciliations.reconcile, RECONCILE, ("receivedAmount",),
      "Reconciliation recorded successfully")
_post("/reconciliations/{row_id}/dispute", "reconciliation", "update", reconciliations.dispute,
      REMARKS, (), "Reconciliation disputed")


@router.get("/settlements/{row_id}/pdf")
def settlement_pdf(row_id: str, request: Request, user: User = _guard("settlement", "read")):
    data = settlements.get(request.app.state.engine, user, id_param(row_id))
    wanted = request.query_params.getlist("disposition")
    disposition = "attachment" if wanted == ["attachment"] else "inline"
    return Response(
        statement.build(data), media_type="application/pdf",
        headers={"Content-Disposition":
                 f'{disposition}; filename="{data["settlementNumber"]}-statement.pdf"'})


@router.post("/settlements/{row_id}/vings-sync", status_code=201)
def vings_sync(row_id: str, request: Request, user: User = _guard("settlement", "update")):
    data = settlements.sync_vings(request.app.state.engine, user, request, id_param(row_id))
    return success(data, "Settlement synced from Vidal VINGS successfully")


@router.post("/settlements/{row_id}/cancel", status_code=201)
def cancel(row_id: str, request: Request, user: User = _guard("settlement", "update")):
    data = settlements.cancel(request.app.state.engine, user, request, id_param(row_id))
    return success(data, "Settlement cancelled successfully")


@router.post("/settlements/from-claim/{claim_type}/{claim_id}", status_code=201)
def from_claim(claim_type: str, claim_id: str, request: Request,
               user: User = _guard("settlement", "create")):
    data = settlements.from_claim(
        request.app.state.engine, user, request, claim_type,
        nest_rules.parse_uuid_pipe(claim_id))
    return success(data, "Settlement initialized from claim successfully")


@router.post("/settlements/from-claim/{claim_type}/{claim_id}/vings-sync", status_code=201)
def sync_from_claim(claim_type: str, claim_id: str, request: Request,
                    user: User = _guard("settlement", "update")):
    data = settlements.sync_from_claim(
        request.app.state.engine, user, request, claim_type,
        nest_rules.parse_uuid_pipe(claim_id))
    return success(data, "Settlement synced from Vidal VINGS successfully")


@router.post("/reconciliations/auto-reconcile/{settlement_id}", status_code=201)
def auto_reconcile(settlement_id: str, request: Request,
                   user: User = _guard("reconciliation", "create")):
    data = reconciliations.auto_reconcile(
        request.app.state.engine, user, request, nest_rules.parse_uuid_pipe(settlement_id))
    return success(data, "Reconciliation matched successfully from settlement")

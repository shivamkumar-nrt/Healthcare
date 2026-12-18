"""Port of blood-bank-returns.service.ts. A returned unit is never put back in stock
automatically: only `evaluate` can release it."""

from sqlalchemy.engine import Engine

from app.core.blood_bank import codes, core, db, flow, http
from app.core.blood_bank.state_machine import assert_request_transition
from app.common.filters.errors import ApiError, not_found
from app.modules.blood_bank_disposal.service import blood_bank_disposal_service as disposal_service
from app.modules.blood_bank_returns.repository import blood_bank_returns_repository as repo
from app.modules.blood_bank_returns.entity.blood_bank_returns_entity import ENTITY, RESPONSE_KEYS
from app.modules.blood_bank_transfusions.service.blood_bank_transfusions_service import equals

def response(row: dict) -> dict:
    return {
        **{k: row[k] for k in RESPONSE_KEYS},
        "returnedAt": db.iso(row["returnedAt"]),
        "evaluatedAt": db.iso(row["evaluatedAt"]),
    }


def list_returns(request, tenant_id: str, query: dict):
    where, params = equals(query, ("status", "issueId", "requestId", "componentId"))
    with request.app.state.engine.connect() as conn:
        return repo.page(conn, request, tenant_id, response, where, params)


def _require(conn, tenant_id: str, return_id: str, *, lock: bool = False) -> dict:
    found = repo.find_return(conn, tenant_id, return_id, lock=lock)
    if not found:
        raise not_found("Return not found")
    return found


def get(engine: Engine, tenant_id: str, return_id: str) -> dict:
    with engine.connect() as conn:
        return response(_require(conn, tenant_id, return_id))


def create(engine: Engine, ctx: core.Ctx, dto: dict) -> dict:
    tenant, reason = ctx.tenant_id, dto["reason"]
    with engine.connect() as conn:
        preview = repo.find_issue(conn, tenant, dto["issueId"])
    if not preview:
        raise not_found("Issue not found")

    with db.unique_conflict("Return number already in use"), engine.begin() as conn:
        component = core.lock_component(conn, tenant, preview["componentId"])
        issue = repo.find_issue(conn, tenant, dto["issueId"], lock=True)
        if not issue:
            raise not_found("Issue not found")
        if issue["status"] != "ISSUED":
            raise ApiError(409, f"Issue is {issue['status']};"
                                " only an ISSUED unit can be returned")
        if component["status"] != "ISSUED":
            raise ApiError(409, f"Blood component is {component['status']};"
                                " only an ISSUED component can be returned")
        # A started or finished transfusion means the blood went into the patient.
        transfusion = repo.find_transfusion(conn, tenant, issue["id"])
        if transfusion and transfusion["status"] != "STOPPED":
            raise ApiError(409, f"A transfusion for this issue is {transfusion['status']};"
                                " the unit cannot be returned")
        core.require_master(conn, tenant, "RETURN_REASON", reason)
        request = flow.lock_request_row(conn, tenant, issue["requestId"])

        number = codes.next_number(conn, tenant, "RETURN", "RET")
        saved = repo.insert_return(conn, {
            "tenantId": tenant, "returnNumber": number, "issueId": issue["id"],
            "requestId": issue["requestId"], "patientId": issue["patientId"],
            "componentId": component["id"], "returnedAt": db.now(),
            "returnedByUserId": ctx.user_id, "reason": reason,
            "condition": dto.get("condition"), "status": "PENDING_EVALUATION",
            "remarks": dto.get("remarks"),
        })
        repo.update_issue(conn, issue, {"status": "RETURNED"})
        core.move_component(conn, ctx, component, "RETURNED", event_type="RETURNED",
                            ref_type="return", ref_id=saved["id"], reason=reason,
                            data={"issueId": issue["id"]})

        fulfilled = max(0, request["fulfilledQuantity"] - 1)
        previous = following = request["status"]
        if previous in ("FULFILLED", "PARTIALLY_FULFILLED"):
            following = "APPROVED" if fulfilled == 0 else "PARTIALLY_FULFILLED"
            assert_request_transition(previous, following)
        repo.update_request(conn, request,
                            {"fulfilledQuantity": fulfilled, "status": following})

        core.audit(conn, ctx, "CREATE", ENTITY, saved["id"], None, {
            "returnNumber": number, "issueId": issue["id"], "componentId": component["id"],
            "reason": reason, "status": "PENDING_EVALUATION"})
        if following != previous:
            core.audit(conn, ctx, "STATUS_CHANGE", "blood_bank_request", request["id"],
                       {"status": previous},
                       {"status": following, "fulfilledQuantity": fulfilled})
        return response(saved)


def _assert_unit_safe_for_stock(conn, tenant_id: str, unit_id: str) -> None:
    """Returned stock re-enters inventory only if its unit is still clean."""
    unit = repo.find_unit(conn, tenant_id, unit_id)
    if not unit:
        raise not_found("Blood unit not found")
    if unit["status"] not in flow.ALLOCATABLE_UNIT_STATUSES:
        raise ApiError(409, f"Blood unit is {unit['status']};"
                            " the component cannot return to stock")
    if repo.count_blocking_tests(conn, tenant_id, unit_id):
        raise ApiError(409, "The unit has a reactive or rejected test result and cannot"
                            " return to stock")


def evaluate(engine: Engine, ctx: core.Ctx, return_id: str, dto: dict) -> dict:
    tenant, outcome, evaluation = ctx.tenant_id, dto["outcome"], dto["evaluation"]
    if outcome == "DISPOSAL_PENDING" and not dto.get("disposalReasonCode"):
        raise http.bad_request(
            "disposalReasonCode is required when the outcome is DISPOSAL_PENDING")
    with engine.connect() as conn:
        preview = _require(conn, tenant, return_id)

    with engine.begin() as conn:
        component = core.lock_component(conn, tenant, preview["componentId"])
        found = _require(conn, tenant, return_id, lock=True)
        if found["status"] != "PENDING_EVALUATION":
            raise ApiError(409, "Return has already been evaluated")
        if component["status"] != "RETURNED":
            raise ApiError(409, f"Blood component is {component['status']};"
                                " only a RETURNED component can be evaluated")
        now = db.now()
        if outcome == "AVAILABLE":
            flow.assert_component_not_expired(component, now)
            _assert_unit_safe_for_stock(conn, tenant, component["unitId"])

        if outcome == "DISPOSAL_PENDING":
            disposal_service.open_disposal(conn, ctx, component, {
                "reasonCode": dto["disposalReasonCode"],
                "category": dto.get("disposalCategory"), "remarks": evaluation,
                "supportingFileId": dto.get("supportingFileId")})
            core.record_event(
                conn, tenant, unit_id=component["unitId"], component_id=component["id"],
                event_type="RETURN_EVALUATED", from_status="RETURNED",
                to_status="DISPOSAL_PENDING", ref_type="return", ref_id=found["id"],
                data={"outcome": outcome}, actor_user_id=ctx.user_id)
        else:
            core.move_component(conn, ctx, component, outcome, event_type="RETURN_EVALUATED",
                                ref_type="return", ref_id=found["id"], reason=evaluation,
                                data={"outcome": outcome})

        saved = repo.update_return(conn, found, {
            "status": "EVALUATED", "finalOutcome": outcome, "evaluation": evaluation,
            "evaluatedByUserId": ctx.user_id, "evaluatedAt": now})
        core.audit(conn, ctx, "STATUS_CHANGE", ENTITY, return_id,
                   {"status": "PENDING_EVALUATION"},
                   {"status": "EVALUATED", "outcome": outcome})
        return response(saved)

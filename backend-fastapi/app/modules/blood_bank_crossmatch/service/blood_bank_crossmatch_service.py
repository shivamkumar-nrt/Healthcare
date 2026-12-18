"""Port of blood-bank-crossmatch.service.ts."""

from sqlalchemy.engine import Engine
from sqlalchemy.exc import IntegrityError

from app.core.blood_bank import codes, core, db, flow, http
from app.core.blood_bank.state_machine import assert_cross_match_transition
from app.common.filters.errors import ApiError, not_found
from app.modules.blood_bank_crossmatch.repository import blood_bank_crossmatch_repository as repo
from app.modules.blood_bank_crossmatch.entity.blood_bank_crossmatch_entity import ENTITY, FILTERS, OPEN_STATUSES


def response(row: dict) -> dict:
    keys = ("id", "crossMatchNumber", "requestId", "patientId", "componentId", "sampleReference",
            "status", "performedByUserId", "verifiedByUserId", "remarks")
    return {**{k: row[k] for k in keys},
            **{k: db.iso(row[k]) for k in ("performedAt", "verifiedAt", "createdAt")}}


def list_cross_matches(request, tenant_id: str, query: dict):
    used = [c for c in FILTERS if query.get(c)]
    with request.app.state.engine.connect() as conn:
        return repo.list_page(conn, request, tenant_id, response,
                              tuple(f't."{c}" = :f_{c}' for c in used),
                              {f"f_{c}": query[c] for c in used})


def _find(conn, tenant_id: str, match_id: str, *, lock: bool = False) -> dict:
    row = repo.find_one(conn, tenant_id, match_id, lock=lock)
    if not row:
        raise not_found("Cross match not found")
    return row


def get(engine: Engine, tenant_id: str, match_id: str) -> dict:
    with engine.connect() as conn:
        return response(_find(conn, tenant_id, match_id))


def _assert_matchable(conn, tenant_id: str, request: dict, component: dict) -> None:
    if component["status"] == "RESERVED":
        if not repo.count_active_reservations(conn, tenant_id, componentId=component["id"],
                                              requestId=request["id"]):
            raise ApiError(409, "Blood component is reserved for another request")
    elif component["status"] != "AVAILABLE":
        raise ApiError(409, f"Blood component is {component['status']}"
                            " and cannot be cross matched")
    flow.assert_component_not_expired(component, db.now())
    flow.assert_unit_allocatable(conn, tenant_id, component["unitId"])
    if component["componentCode"] != request["componentCode"]:
        raise http.bad_request("Blood component does not match the component type requested")


def _assert_group_compatible(conn, tenant_id: str, request: dict, component: dict) -> None:
    """Enforced only when the tenant has configured a matrix; otherwise cross
    matching stays a manual laboratory result."""
    matrix = core.get_settings(conn, tenant_id)["compatibilityMatrix"]
    if matrix is None:  # an empty matrix is configured, and accepts nothing
        return
    patient = core.assert_patient_in_tenant(conn, tenant_id, request["patientId"])
    if not patient["bloodGroup"]:
        raise http.bad_request("Patient blood group is not recorded;"
                               " it is required to check compatibility")
    accepted = matrix.get(patient["bloodGroup"])
    if not accepted or component["bloodGroup"] not in accepted:
        raise http.bad_request(f"Blood group {component['bloodGroup']} is not compatible with"
                               " the patient's group under the configured matrix")


def create(engine: Engine, ctx: core.Ctx, dto: dict) -> dict:
    tenant = ctx.tenant_id
    try:
        with engine.begin() as conn:
            request = repo.find_request(conn, tenant, dto["requestId"])
            if not request:
                raise not_found("Blood request not found")
            flow.assert_request_allocatable(request)

            # The row lock keeps the unit from being reserved or expired by someone
            # else between these checks and the insert.
            component = core.lock_component(conn, tenant, dto["componentId"])
            _assert_matchable(conn, tenant, request, component)
            _assert_group_compatible(conn, tenant, request, component)
            if repo.count_open(conn, tenant, request["id"], component["id"], OPEN_STATUSES):
                raise ApiError(409, "A cross match for this request and component"
                                    " is already open")

            number = codes.next_number(conn, tenant, "CROSS_MATCH", "XM")
            saved = repo.insert(conn, {
                "tenantId": tenant, "crossMatchNumber": number, "requestId": request["id"],
                "patientId": request["patientId"], "componentId": component["id"],
                "sampleReference": dto["sampleReference"], "status": "PENDING",
            })
            core.audit(conn, ctx, "CREATE", ENTITY, saved["id"], None, {
                "crossMatchNumber": number, "requestId": request["id"],
                "componentId": component["id"], "status": "PENDING"})
            return response(saved)
    except IntegrityError as error:
        if not db.is_unique_violation(error):
            raise
        raise ApiError(409, "Cross match number already in use") from None


def record_result(engine: Engine, ctx: core.Ctx, match_id: str, dto: dict) -> dict:
    tenant, status = ctx.tenant_id, dto["status"]
    with engine.begin() as conn:
        row = _find(conn, tenant, match_id, lock=True)
        source = row["status"]
        assert_cross_match_transition(source, status)
        component = repo.find_component(conn, tenant, row["componentId"])
        if not component:
            raise not_found("Blood component not found")

        now = db.now()
        remarks = dto.get("remarks")
        saved = repo.update(conn, row, {
            "status": status, "remarks": row["remarks"] if remarks is None else remarks,
            "performedByUserId": ctx.user_id, "performedAt": now})
        core.record_event(conn, tenant, unit_id=component["unitId"], component_id=component["id"],
                          event_type="CROSS_MATCHED", actor_user_id=ctx.user_id,
                          ref_type="cross_match", ref_id=match_id,
                          data={"requestId": row["requestId"], "result": status}, occurred_at=now)
        core.audit(conn, ctx, "STATUS_CHANGE", ENTITY, match_id, {"status": source},
                   {"status": status})
        return response(saved)


def verify(engine: Engine, ctx: core.Ctx, match_id: str) -> dict:
    with engine.begin() as conn:
        row = _find(conn, ctx.tenant_id, match_id, lock=True)
        if row["status"] != "COMPATIBLE":
            raise ApiError(409, "Only a COMPATIBLE cross match can be verified")
        if row["verifiedAt"]:
            raise ApiError(409, "Cross match is already verified")
        saved = repo.update(conn, row,
                            {"verifiedByUserId": ctx.user_id, "verifiedAt": db.now()})
        core.audit(conn, ctx, "UPDATE", ENTITY, match_id, {"verified": False}, {"verified": True})
        return response(saved)


def cancel(engine: Engine, ctx: core.Ctx, match_id: str, reason: str | None) -> dict:
    with engine.begin() as conn:
        row = _find(conn, ctx.tenant_id, match_id, lock=True)
        source = row["status"]
        assert_cross_match_transition(source, "CANCELLED")
        if repo.count_active_reservations(conn, ctx.tenant_id, crossMatchId=match_id):
            raise ApiError(409, "Release the reservation backed by this cross match first")
        saved = repo.update(conn, row,
                            {"status": "CANCELLED", **({"remarks": reason} if reason else {})})
        core.audit(conn, ctx, "STATUS_CHANGE", ENTITY, match_id, {"status": source},
                   {"status": "CANCELLED", "reason": reason})
        return response(saved)

"""Port of blood-bank-reservations.service.ts.

Reserving holds one AVAILABLE component for one request. Moving a unit to another
request is a release followed by a new reservation (and a new cross match).
"""

from sqlalchemy.engine import Engine
from sqlalchemy.exc import IntegrityError

from app.core.blood_bank import codes, core, db, flow, http, utils
from app.common.filters.errors import ApiError, not_found
from app.modules.blood_bank_reservations.repository import blood_bank_reservations_repository as repo
from app.modules.blood_bank_reservations.entity.blood_bank_reservations_entity import (
    ALREADY_RESERVED, ENTITY, FILTERS, RESPONSE_KEYS)


def response(row: dict) -> dict:
    return {**{k: row[k] for k in RESPONSE_KEYS},
            **{k: db.iso(row[k]) for k in ("reservedAt", "expiresAt", "releasedAt")}}


def list_reservations(request, tenant_id: str, query: dict):
    used = [c for c in FILTERS if query.get(c)]
    with request.app.state.engine.connect() as conn:
        return repo.list_page(conn, request, tenant_id, response,
                              where=tuple(f't."{c}" = :f_{c}' for c in used),
                              params={f"f_{c}": query[c] for c in used})


def _required(row: dict | None, label: str) -> dict:
    if not row:
        raise not_found(f"{label} not found")
    return row


def get(engine: Engine, tenant_id: str, reservation_id: str) -> dict:
    with engine.connect() as conn:
        return response(_required(repo.find_by_id(conn, tenant_id, reservation_id),
                                  "Reservation"))


def create(engine: Engine, ctx: core.Ctx, dto: dict) -> dict:
    try:
        with engine.begin() as conn:
            return _reserve(conn, ctx, dto)
    except IntegrityError as error:
        if not db.is_unique_violation(error):
            raise
        raise ApiError(409, ALREADY_RESERVED) from None


def _reserve(conn, ctx: core.Ctx, dto: dict) -> dict:
    tenant = ctx.tenant_id
    # Component first, then request: the same order issue uses, so two flows never
    # wait on each other's locks in opposite directions.
    component = core.lock_component(conn, tenant, dto["componentId"])
    request = flow.lock_request_row(conn, tenant, dto["requestId"])
    match = _required(repo.find_cross_match(conn, tenant, dto["crossMatchId"]), "Cross match")
    if match["requestId"] != request["id"] or match["componentId"] != component["id"]:
        raise http.bad_request("Cross match does not belong to this request and component")
    if match["patientId"] != request["patientId"]:
        raise http.bad_request("Cross match patient does not match the request")
    if match["status"] != "COMPATIBLE":
        raise ApiError(409, f"Cross match is {match['status']};"
                            " a COMPATIBLE cross match is required")
    flow.assert_request_allocatable(request)

    if (repo.count_active(conn, tenant, componentId=component["id"])
            or component["status"] == "RESERVED"):
        raise ApiError(409, ALREADY_RESERVED)
    if component["status"] != "AVAILABLE":
        raise ApiError(409, f"Blood component is {component['status']} and cannot be reserved")
    now = db.now()
    flow.assert_component_not_expired(component, now)
    flow.assert_unit_allocatable(conn, tenant, component["unitId"])

    active = repo.count_active(conn, tenant, requestId=request["id"])
    if active + request["fulfilledQuantity"] >= request["quantity"]:
        raise ApiError(409, "The request already has all of its requested units"
                            " reserved or issued")

    hours = core.get_settings(conn, tenant)["reservationExpiryHours"]
    number = codes.next_number(conn, tenant, "RESERVATION", "RSV")
    saved = repo.insert(conn, {
        "tenantId": tenant, "reservationNumber": number, "requestId": request["id"],
        "patientId": request["patientId"], "componentId": component["id"],
        "crossMatchId": match["id"], "reservedByUserId": ctx.user_id, "reservedAt": now,
        "expiresAt": None if hours is None else utils.hours_from_now(now, hours),
        "status": "ACTIVE",
    })
    core.move_component(conn, ctx, component, "RESERVED", event_type="RESERVED",
                        ref_type="reservation", ref_id=saved["id"],
                        data={"requestId": request["id"]})
    core.audit(conn, ctx, "CREATE", ENTITY, saved["id"], None, {
        "reservationNumber": number, "requestId": request["id"],
        "componentId": component["id"], "status": "ACTIVE"})
    return response(saved)


def release(engine: Engine, ctx: core.Ctx, reservation_id: str, reason: str) -> dict:
    tenant = ctx.tenant_id
    with engine.connect() as conn:
        preview = _required(repo.find_by_id(conn, tenant, reservation_id), "Reservation")
    with engine.begin() as conn:
        component = core.lock_component(conn, tenant, preview["componentId"])
        row = _required(repo.find_by_id(conn, tenant, reservation_id, lock=True),
                        "Reservation")
        if row["status"] != "ACTIVE":
            raise ApiError(409, f"Reservation is {row['status']} and cannot be released")
        before = component["status"]
        saved = repo.update(conn, row, {
            "status": "RELEASED", "releasedAt": db.now(), "releasedByUserId": ctx.user_id,
            "releaseReason": reason})
        # The expiry job may already have moved the unit on; the reservation must
        # still be closed so it stops counting against the request.
        if component["status"] == "RESERVED":
            core.move_component(conn, ctx, component, "AVAILABLE",
                                event_type="RESERVATION_RELEASED", ref_type="reservation",
                                ref_id=reservation_id, reason=reason)
        core.audit(conn, ctx, "STATUS_CHANGE", ENTITY, reservation_id, {"status": "ACTIVE"},
                   {"status": "RELEASED", "reason": reason, "componentStatus": before})
        return response(saved)

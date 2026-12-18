"""Port of blood-bank-issues.service.ts."""

from sqlalchemy.engine import Engine
from sqlalchemy.exc import IntegrityError

from app.core.blood_bank import core, db, flow, http
from app.core.blood_bank.state_machine import assert_request_transition
from app.common.filters.errors import ApiError, forbidden, not_found
from app.modules.blood_bank_issues.repository import blood_bank_issues_repository as repo
from app.modules.blood_bank_issues.entity.blood_bank_issues_entity import APPROVE_PERMISSION, ENTITY, FILTERS, RETURNABLE

def response(row: dict) -> dict:
    keys = ("id", "issueNumber", "requestId", "patientId", "componentId", "unitId",
            "reservationId", "issuedByUserId", "authorizedByUserId", "receivingDepartmentId",
            "receivedByName", "status", "remarks")
    return {**{k: row[k] for k in keys}, "issuedAt": db.iso(row["issuedAt"])}


def list_issues(request, tenant_id: str, query: dict):
    used = [c for c in FILTERS if query.get(c)]
    where = [f't."{c}" = :f_{c}' for c in used]
    if query.get("returnable") == "true":
        where.append(RETURNABLE)
    with request.app.state.engine.connect() as conn:
        return repo.list_page(conn, request, tenant_id, response, tuple(where),
                              {f"f_{c}": query[c] for c in used})


def _required(row: dict | None, label: str) -> dict:
    if not row:
        raise not_found(f"{label} not found")
    return row


def get(engine: Engine, tenant_id: str, issue_id: str) -> dict:
    with engine.connect() as conn:
        return response(_required(repo.find_issue(conn, tenant_id, issue_id), "Issue"))


def _by_key(engine: Engine, tenant_id: str, key: str) -> dict | None:
    with engine.connect() as conn:
        existing = repo.find_by_key(conn, tenant_id, key)
        return response(existing) if existing else None


def _authorizer(conn, ctx: core.Ctx, dto: dict) -> str:
    """An issue hands blood to a patient, so it needs a second authority unless the
    person issuing already holds the approval permission themselves."""
    tenant, named = ctx.tenant_id, dto.get("authorizedByUserId")
    if core.has_permission(conn, ctx.user_id, ctx.user_type, tenant, APPROVE_PERMISSION):
        return ctx.user_id
    if not named:
        raise forbidden("Issuing blood needs authorisation from a user holding issue approval")
    if named == ctx.user_id:
        raise forbidden("You cannot authorise your own issue")
    user = flow.assert_active_tenant_user(conn, tenant, named, "Authoriser")
    if not core.has_permission(conn, user["id"], user["userType"], tenant, APPROVE_PERMISSION):
        raise forbidden("The named authoriser does not hold issue approval")
    return user["id"]


def create(engine: Engine, ctx: core.Ctx, dto: dict) -> tuple[dict, bool]:
    """(issue, replayed): replayed when an idempotent retry returned the original."""
    tenant, key = ctx.tenant_id, dto.get("idempotencyKey")
    if key:
        existing = _by_key(engine, tenant, key)
        if existing:
            return existing, True

    with engine.connect() as conn:
        authorizer = _authorizer(conn, ctx, dto)
        preview = _required(repo.find_reservation(conn, tenant, dto["reservationId"]),
                             "Reservation")
    try:
        with engine.begin() as conn:
            return _issue(conn, ctx, dto, preview, authorizer), False
    except IntegrityError as error:
        if not db.is_unique_violation(error):
            raise
        existing = _by_key(engine, tenant, key) if key else None
        if existing:
            return existing, True
        raise ApiError(409, "Unit is already issued") from None


def _issue(conn, ctx: core.Ctx, dto: dict, preview: dict, authorizer: str) -> dict:
    tenant = ctx.tenant_id
    # Lock order is component, reservation, request everywhere.
    component = repo.lock_component(conn, tenant, preview["componentId"])
    reservation = _required(repo.find_reservation(conn, tenant, dto["reservationId"], lock=True),
                                "Reservation")
    request = repo.lock_request(conn, tenant, reservation["requestId"])

    if reservation["status"] != "ACTIVE":
        raise ApiError(409, f"Reservation is {reservation['status']} and cannot be issued")
    now = db.now()
    if reservation["expiresAt"] and reservation["expiresAt"] <= now:
        raise ApiError(409, "Reservation has expired")
    if component["status"] != "RESERVED":
        raise ApiError(409, f"Blood component is {component['status']};"
                            " only a RESERVED component can be issued")
    # Expired stock is refused here but not marked: the expiry job owns that
    # status change and its event trail.
    flow.assert_component_not_expired(component, now)
    flow.assert_unit_allocatable(conn, tenant, component["unitId"])

    match = repo.find_cross_match(conn, tenant, reservation["crossMatchId"])
    if not match or match["status"] != "COMPATIBLE":
        raise ApiError(409, "The reservation has no COMPATIBLE cross match")
    flow.assert_request_allocatable(request)
    if (request["patientId"] != reservation["patientId"]
            or match["patientId"] != request["patientId"]):
        raise ApiError(409, "Reservation does not match the request patient")

    department = dto.get("receivingDepartmentId")
    if department and not repo.find_department(conn, tenant, department):
        raise http.bad_request("Receiving department is not available for this tenant")

    number = repo.next_number(conn, tenant)
    saved = repo.insert_issue(conn, {
        "tenantId": tenant, "issueNumber": number, "requestId": request["id"],
        "patientId": request["patientId"], "componentId": component["id"],
        "unitId": component["unitId"], "reservationId": reservation["id"], "issuedAt": now,
        "issuedByUserId": ctx.user_id, "authorizedByUserId": authorizer,
        "receivingDepartmentId": department, "receivedByName": dto.get("receivedByName"),
        "status": "ISSUED", "remarks": dto.get("remarks"),
        "idempotencyKey": dto.get("idempotencyKey"),
    })
    repo.consume_reservation(conn, reservation)
    core.move_component(conn, ctx, component, "ISSUED", event_type="ISSUED", ref_type="issue",
                        ref_id=saved["id"],
                        data={"requestId": request["id"], "authorizedByUserId": authorizer})

    before = request["status"]
    fulfilled = request["fulfilledQuantity"] + 1
    after = "FULFILLED" if fulfilled >= request["quantity"] else "PARTIALLY_FULFILLED"
    assert_request_transition(before, after)
    repo.update_request(conn, request, {"fulfilledQuantity": fulfilled, "status": after})

    core.audit(conn, ctx, "CREATE", ENTITY, saved["id"], None, {
        "issueNumber": number, "requestId": request["id"], "componentId": component["id"],
        "authorizedByUserId": authorizer, "status": "ISSUED"})
    core.audit(conn, ctx, "STATUS_CHANGE", "blood_bank_request", request["id"],
               {"status": before}, {"status": after, "fulfilledQuantity": fulfilled})
    return response(saved)

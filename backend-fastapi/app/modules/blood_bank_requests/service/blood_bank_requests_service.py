"""Port of blood-bank-requests.service.ts."""

from sqlalchemy.engine import Engine
from sqlalchemy.exc import IntegrityError

from app.core.blood_bank import codes, core, db, flow, http, utils
from app.core.blood_bank.state_machine import assert_request_transition
from app.common.filters.errors import ApiError, forbidden, not_found
from app.modules.blood_bank_requests.repository import blood_bank_requests_repository as repo
from app.modules.blood_bank_requests.entity.blood_bank_requests_entity import (
    EDITABLE, ENTITY, FILTERS, OPTIONAL, REQUIRED_AT_GRACE, RESPONSE_KEYS, RESPONSE_TIMES,
)


def response(row: dict, patient: dict | None) -> dict:
    return {
        **{k: row[k] for k in RESPONSE_KEYS},
        "patient": patient,
        **{k: db.iso(row[k]) for k in RESPONSE_TIMES},
    }


def _patients(conn, ids: list) -> dict:
    return {patient["id"]: patient for patient in repo.patients_by_id(conn, ids)}


def list_requests(request, tenant_id: str, query: dict):
    where, params = [], {}
    for column in FILTERS:
        if query.get(column):
            where.append(f't."{column}" = :f_{column}')
            params[f"f_{column}"] = query[column]
    for column, start, end in (("requiredAt", "requiredFrom", "requiredTo"),
                               ("createdAt", "createdFrom", "createdTo")):
        utils.date_range(f't."{column}"', column, query.get(start), query.get(end), where, params)
    with request.app.state.engine.connect() as conn:
        data, meta, links = repo.list_page(conn, request, tenant_id, tuple(where), params)
        patients = _patients(conn, [row["patientId"] for row in data])
    return [response(row, patients.get(row["patientId"])) for row in data], meta, links


def _load(conn, tenant_id: str, request_id: str) -> dict:
    row = repo.find(conn, tenant_id, request_id)
    if not row:
        raise not_found("Blood request not found")
    return response(row, _patients(conn, [row["patientId"]]).get(row["patientId"]))


def get(engine: Engine, tenant_id: str, request_id: str) -> dict:
    with engine.connect() as conn:
        return _load(conn, tenant_id, request_id)


def _by_key(engine: Engine, tenant_id: str, key: str) -> dict | None:
    with engine.connect() as conn:
        existing = repo.find_by_key(conn, tenant_id, key)
        return _load(conn, tenant_id, existing["id"]) if existing else None


def _validate_references(conn, tenant_id: str, data: dict) -> None:
    if data.get("requiredAt"):
        required = utils.parse_date(data["requiredAt"])
        if required and required < db.now() - REQUIRED_AT_GRACE:
            raise http.bad_request("requiredAt cannot be in the past")
    if data.get("departmentId"):
        if not repo.find_department(conn, tenant_id, data["departmentId"]):
            raise http.bad_request("Department is not available for this tenant")
    if data.get("doctorUserId"):
        flow.assert_active_tenant_user(conn, tenant_id, data["doctorUserId"], "Doctor")
    if data.get("bloodBankId"):
        core.assert_blood_bank(conn, tenant_id, data["bloodBankId"], require_active=True)
    if data.get("componentCode"):
        core.require_master(conn, tenant_id, "COMPONENT", data["componentCode"])
    if data.get("priority"):
        core.require_master(conn, tenant_id, "REQUEST_PRIORITY", data["priority"])


def create(engine: Engine, ctx: core.Ctx, dto: dict) -> tuple[dict, bool]:
    """(request, replayed): replayed when an idempotent retry returned the original."""
    tenant, key = ctx.tenant_id, dto.get("idempotencyKey")
    if key:
        existing = _by_key(engine, tenant, key)
        if existing:
            return existing, True
    try:
        with engine.begin() as conn:
            core.assert_patient_in_tenant(conn, tenant, dto["patientId"])
            _validate_references(conn, tenant, dto)
            status = "SUBMITTED" if dto.get("submit") else "DRAFT"
            number = codes.next_number(conn, tenant, "REQUEST", "REQ")
            saved = repo.insert(conn, {
                "tenantId": tenant, "requestNumber": number, "patientId": dto["patientId"],
                **{k: dto.get(k) for k in OPTIONAL},
                "componentCode": dto["componentCode"], "bloodGroup": dto["bloodGroup"],
                "quantity": dto["quantity"], "fulfilledQuantity": 0, "priority": dto["priority"],
                "requiredAt": utils.parse_date(dto["requiredAt"]), "status": status,
                "requestedByUserId": ctx.user_id, "idempotencyKey": key,
            })
            core.audit(conn, ctx, "CREATE", ENTITY, saved["id"], None, {
                "requestNumber": number, "status": status,
                "componentCode": dto["componentCode"], "quantity": dto["quantity"]})
            if dto.get("submit"):
                core.audit(conn, ctx, "STATUS_CHANGE", ENTITY, saved["id"], {"status": "DRAFT"},
                           {"status": "SUBMITTED"})
    except IntegrityError as error:
        if not db.is_unique_violation(error):
            raise
        # Two retries raced past the pre-check; the loser returns the winner.
        existing = _by_key(engine, tenant, key) if key else None
        if existing:
            return existing, True
        raise ApiError(409, "A matching blood request already exists") from None
    return get(engine, tenant, saved["id"]), False


def update(engine: Engine, ctx: core.Ctx, request_id: str, dto: dict) -> dict:
    with engine.begin() as conn:
        row = flow.lock_request_row(conn, ctx.tenant_id, request_id)
        if row["status"] != "DRAFT":
            raise ApiError(409, "Only a draft request can be edited")
        _validate_references(conn, ctx.tenant_id, dto)
        changes = {k: dto[k] for k in EDITABLE if k in dto and k != "requiredAt"}
        if dto.get("requiredAt"):
            changes["requiredAt"] = utils.parse_date(dto["requiredAt"])
        repo.update(conn, row, changes)
        core.audit(conn, ctx, "UPDATE", ENTITY, request_id, None,
                   {"fields": [k for k in EDITABLE if k in changes]})
    return get(engine, ctx.tenant_id, request_id)


def _transition(engine: Engine, ctx: core.Ctx, request_id: str, target: str, *,
                allowed_from: tuple = (), patch: dict | None = None, reason: str | None = None,
                maker_checker: bool = False, block_when_reserved: bool = False) -> dict:
    with engine.begin() as conn:
        row = flow.lock_request_row(conn, ctx.tenant_id, request_id)
        source = row["status"]
        if allowed_from and source not in allowed_from:
            raise ApiError(409, f"Blood request cannot move from {source} to {target}")
        assert_request_transition(source, target)
        if block_when_reserved and repo.count_active_reservations(conn, ctx.tenant_id,
                                                                  request_id):
            raise ApiError(409, "Release the active reservations of this request first")
        if maker_checker and row["requestedByUserId"] == ctx.user_id:
            raise forbidden("A blood request cannot be approved by the person who raised it")
        repo.update(conn, row, {"status": target, **(patch or {})})
        core.audit(conn, ctx, "STATUS_CHANGE", ENTITY, request_id, {"status": source},
                   {"status": target, "reason": reason})
    return get(engine, ctx.tenant_id, request_id)


def submit(engine, ctx, request_id):
    return _transition(engine, ctx, request_id, "SUBMITTED")


def acknowledge(engine, ctx, request_id):
    return _transition(engine, ctx, request_id, "PENDING", allowed_from=("SUBMITTED",))


def approve(engine, ctx, request_id):
    # APPROVED is also reachable from fulfilled states when a unit is returned;
    # that is not an approval.
    return _transition(engine, ctx, request_id, "APPROVED", allowed_from=("SUBMITTED", "PENDING"),
                       maker_checker=True,
                       patch={"approvedByUserId": ctx.user_id, "approvedAt": db.now()})


def reject(engine, ctx, request_id, reason):
    return _transition(engine, ctx, request_id, "REJECTED", reason=reason,
                       patch={"decisionReason": reason})


def cancel(engine, ctx, request_id, reason):
    return _transition(engine, ctx, request_id, "CANCELLED", reason=reason,
                       block_when_reserved=True, patch={"decisionReason": reason})


def complete(engine, ctx, request_id):
    return _transition(engine, ctx, request_id, "COMPLETED",
                       allowed_from=("FULFILLED", "PARTIALLY_FULFILLED"), block_when_reserved=True)

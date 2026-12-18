"""Port of blood-bank-disposal.service.ts.

`open_disposal` / `open_unit_disposal` run inside the caller's transaction, with the
component or unit row locked (returns use it too).
"""

from uuid import uuid4

from sqlalchemy.engine import Engine

from app.core.blood_bank import core, db, http
from app.core.blood_bank.state_machine import (InvalidTransitionError,
                                               assert_disposal_restore_target,
                                               assert_disposal_transition,
                                               assert_unit_transition)
from app.core.blood_bank.utils import date_range, escape_like
from app.common.filters.errors import ApiError, forbidden, not_found
from app.modules.blood_bank_disposal.repository import blood_bank_disposal_repository as repo
from app.modules.blood_bank_disposal.entity.blood_bank_disposal_entity import ALREADY, DISPOSABLE, ENTITY

def response(row: dict) -> dict:
    return {
        **{k: row[k] for k in (
            "id", "disposalNumber", "componentId", "unitId", "bloodBankId", "bloodGroup",
            "reasonCode", "category", "previousStatus", "status", "requestedByUserId",
            "reviewedByUserId", "approvedByUserId", "disposedByUserId", "decisionReason",
            "remarks", "supportingFileId")},
        **{k: row.get(k) for k in ("componentNumber", "componentCode", "unitNumber")},
        **{k: db.iso(row[k]) for k in ("requestedAt", "reviewedAt", "approvedAt",
                                       "disposedAt")},
    }


def _detail(conn, tenant_id: str, disposal_id: str) -> dict:
    found = repo.detail(conn, tenant_id, disposal_id)
    if not found:
        raise not_found("Disposal not found")
    return found


def list_disposals(request, tenant_id: str, query: dict):
    where, params = [], {}
    for column in ("status", "reasonCode", "bloodBankId", "bloodGroup"):
        if query.get(column):
            where.append(f't."{column}" = :{column}')
            params[column] = query[column]
    date_range('t."requestedAt"', "requested", query.get("requestedFrom"),
               query.get("requestedTo"), where, params)
    date_range('t."disposedAt"', "disposed", query.get("disposedFrom"),
               query.get("disposedTo"), where, params)
    if query.get("search"):
        where.append('(t."disposalNumber" ILIKE :pattern OR u."unitNumber" ILIKE :pattern)')
        params["pattern"] = f"%{escape_like(query['search'])}%"
    with request.app.state.engine.connect() as conn:
        return repo.list_page(conn, request, tenant_id, response, tuple(where), params)


def get(engine: Engine, tenant_id: str, disposal_id: str) -> dict:
    with engine.connect() as conn:
        disposal = _detail(conn, tenant_id, disposal_id)
        events = repo.unit_events(conn, tenant_id, disposal["unitId"], disposal["componentId"])
    timeline = [{"source": "EVENT", "type": e["eventType"], "at": db.iso(e["occurredAt"]),
                 "actorUserId": e["actorUserId"], "fromStatus": e["fromStatus"],
                 "toStatus": e["toStatus"]} for e in events]
    for kind, at, actor in (("REQUESTED", "requestedAt", "requestedByUserId"),
                            ("REVIEWED", "reviewedAt", "reviewedByUserId"),
                            ("APPROVED", "approvedAt", "approvedByUserId"),
                            ("DISPOSED", "disposedAt", "disposedByUserId")):
        if disposal[at]:
            timeline.append({"source": "DISPOSAL", "type": kind, "at": db.iso(disposal[at]),
                             "actorUserId": disposal[actor], "fromStatus": None,
                             "toStatus": None})
    # On a shared millisecond keep the order things happened: a request, review or approval
    # is stamped before its event is written, the disposal itself after.
    rank = {"REQUESTED": 0, "REVIEWED": 0, "APPROVED": 0, "DISPOSED": 2}
    timeline.sort(key=lambda entry: (
        entry["at"], rank[entry["type"]] if entry["source"] == "DISPOSAL" else 1))
    return {**response(disposal), "timeline": timeline}


def _response_of(engine: Engine, tenant_id: str, disposal_id: str) -> dict:
    with engine.connect() as conn:
        return response(_detail(conn, tenant_id, disposal_id))


def create(engine: Engine, ctx: core.Ctx, dto: dict) -> dict:
    component_id, unit_id = dto.get("componentId"), dto.get("unitId")
    if bool(component_id) == bool(unit_id):
        raise http.bad_request("Provide exactly one of componentId or unitId")
    data = {k: dto.get(k) for k in ("reasonCode", "category", "remarks", "supportingFileId")}
    with engine.begin() as conn:
        if component_id:
            component = repo.lock_component(conn, ctx.tenant_id, component_id)
            saved = open_disposal(conn, ctx, component, data)
        else:
            unit = repo.lock_unit(conn, ctx.tenant_id, unit_id)
            saved = open_unit_disposal(conn, ctx, unit, data)
    return _response_of(engine, ctx.tenant_id, saved["id"])


def open_disposal(conn, ctx: core.Ctx, component: dict, data: dict) -> dict:
    """Opens a disposal for one component. `data`: reasonCode and optionally category,
    remarks, supportingFileId. Returns the disposal row."""
    if component["tenantId"] != ctx.tenant_id:
        raise not_found("Blood component not found")
    if component["status"] not in DISPOSABLE:
        raise ApiError(409, f"A {component['status']} component cannot be sent for disposal")
    if repo.open_for_component(conn, ctx.tenant_id, component["id"]):
        raise ApiError(409, ALREADY)
    core.require_master(conn, ctx.tenant_id, "DISPOSAL_REASON", data["reasonCode"])
    file_id = _supporting_file(conn, ctx.tenant_id, data.get("supportingFileId"))

    previous = component["status"]
    disposal = _insert(conn, ctx, component["id"], component["unitId"], component, previous,
                       data, file_id)
    core.move_component(conn, ctx, component, "DISPOSAL_PENDING",
                        event_type="DISPOSAL_REQUESTED", ref_type="disposal",
                        ref_id=disposal["id"], reason=data["reasonCode"],
                        data={"disposalNumber": disposal["disposalNumber"]},
                        patch={"statusBeforeDisposal": previous})
    return disposal


def open_unit_disposal(conn, ctx: core.Ctx, unit: dict, data: dict) -> dict:
    """Whole-unit disposal: only a REJECTED unit that never produced components."""
    if unit["tenantId"] != ctx.tenant_id:
        raise not_found("Blood unit not found")
    if unit["status"] != "REJECTED":
        raise ApiError(409, f"A {unit['status']} unit cannot be disposed as a whole;"
                            " only a rejected unit can")
    if repo.unit_has_components(conn, ctx.tenant_id, unit["id"]):
        raise ApiError(409, "This unit has components; dispose of each component instead")
    if repo.open_for_unit(conn, ctx.tenant_id, unit["id"]):
        raise ApiError(409, ALREADY)
    core.require_master(conn, ctx.tenant_id, "DISPOSAL_REASON", data["reasonCode"])
    file_id = _supporting_file(conn, ctx.tenant_id, data.get("supportingFileId"))

    disposal = _insert(conn, ctx, None, unit["id"], unit, unit["status"], data, file_id)
    _move_unit(conn, ctx, unit, "DISPOSAL_PENDING", "DISPOSAL_REQUESTED", disposal,
               data["reasonCode"])
    return disposal


def _insert(conn, ctx, component_id, unit_id, stock: dict, previous: str, data: dict,
            file_id) -> dict:
    number = repo.next_number(conn, ctx.tenant_id)
    with db.unique_conflict(ALREADY):
        saved = repo.insert_disposal(conn, {
            "id": str(uuid4()), "tenantId": ctx.tenant_id, "disposalNumber": number,
            "componentId": component_id, "unitId": unit_id,
            "bloodBankId": stock["bloodBankId"], "bloodGroup": stock["bloodGroup"],
            "reasonCode": data["reasonCode"], "category": data.get("category"),
            "previousStatus": previous, "status": "PENDING", "requestedByUserId": ctx.user_id,
            "requestedAt": db.now(), "remarks": data.get("remarks"),
            "supportingFileId": file_id,
        })
    core.audit(conn, ctx, "CREATE", ENTITY, saved["id"], None, {
        "disposalNumber": number, "status": "PENDING", "componentId": component_id,
        "unitId": unit_id, "reasonCode": data["reasonCode"]})
    return saved


def _supporting_file(conn, tenant_id: str, file_id: str | None) -> str | None:
    """The supporting document must be a File Manager file of this tenant."""
    if not file_id:
        return None
    found = repo.find_file(conn, tenant_id, file_id)
    if not found:
        raise http.bad_request("Supporting file not found")
    return found["id"]


def _lock(conn, tenant_id: str, disposal_id: str) -> dict:
    found = repo.find_disposal(conn, tenant_id, disposal_id, lock=True)
    if not found:
        raise not_found("Disposal not found")
    return found


def _audit_step(conn, ctx, disposal: dict, source: str) -> None:
    core.audit(conn, ctx, "STATUS_CHANGE", ENTITY, disposal["id"], {"status": source},
               {"status": disposal["status"], "disposalNumber": disposal["disposalNumber"]})


def _step_event(conn, ctx, disposal: dict, event_type: str, source: str) -> None:
    """A workflow step that moves no stock (review, approval)."""
    core.record_event(
        conn, ctx.tenant_id, unit_id=disposal["unitId"], component_id=disposal["componentId"],
        event_type=event_type, from_status=source, to_status=disposal["status"],
        ref_type="disposal", ref_id=disposal["id"],
        data={"disposalNumber": disposal["disposalNumber"], "scope": "DISPOSAL"},
        actor_user_id=ctx.user_id)


def review(engine: Engine, ctx: core.Ctx, disposal_id: str) -> dict:
    with engine.begin() as conn:
        disposal = _lock(conn, ctx.tenant_id, disposal_id)
        source = disposal["status"]
        assert_disposal_transition(source, "UNDER_REVIEW")
        saved = repo.update_disposal(conn, disposal, {
            "status": "UNDER_REVIEW", "reviewedByUserId": ctx.user_id, "reviewedAt": db.now()})
        _step_event(conn, ctx, saved, "DISPOSAL_REVIEWED", source)
        _audit_step(conn, ctx, saved, source)
    return _response_of(engine, ctx.tenant_id, disposal_id)


def approve(engine: Engine, ctx: core.Ctx, disposal_id: str, dto: dict) -> dict:
    with engine.begin() as conn:
        disposal = _lock(conn, ctx.tenant_id, disposal_id)
        source = disposal["status"]
        assert_disposal_transition(source, "APPROVED")
        settings = core.get_settings(conn, ctx.tenant_id)
        if settings["disposalRequireDistinctApprover"] \
                and disposal["requestedByUserId"] == ctx.user_id:
            raise forbidden("A disposal cannot be approved by the person who requested it")
        remarks = dto.get("remarks")
        saved = repo.update_disposal(conn, disposal, {
            "status": "APPROVED", "approvedByUserId": ctx.user_id, "approvedAt": db.now(),
            "decisionReason": disposal["decisionReason"] if remarks is None else remarks})
        _step_event(conn, ctx, saved, "DISPOSAL_APPROVED", source)
        _audit_step(conn, ctx, saved, source)
    return _response_of(engine, ctx.tenant_id, disposal_id)


def reject(engine: Engine, ctx: core.Ctx, disposal_id: str, reason: str) -> dict:
    with engine.begin() as conn:
        disposal = _lock(conn, ctx.tenant_id, disposal_id)
        source = disposal["status"]
        assert_disposal_transition(source, "REJECTED")
        _restore_stock(conn, ctx, disposal, "REJECTED", reason)
        saved = repo.update_disposal(conn, disposal,
                          {"status": "REJECTED", "decisionReason": reason})
        _audit_step(conn, ctx, saved, source)
    return _response_of(engine, ctx.tenant_id, disposal_id)


def cancel(engine: Engine, ctx: core.Ctx, disposal_id: str) -> dict:
    with engine.begin() as conn:
        disposal = _lock(conn, ctx.tenant_id, disposal_id)
        source = disposal["status"]
        if disposal["requestedByUserId"] != ctx.user_id and not core.has_permission(
                conn, ctx.user_id, ctx.user_type, ctx.tenant_id,
                "tenant:blood_bank.disposal:approve"):
            raise forbidden("Only the requester or an approver can cancel a disposal")
        assert_disposal_transition(source, "CANCELLED")
        _restore_stock(conn, ctx, disposal, "CANCELLED", "Disposal cancelled")
        saved = repo.update_disposal(conn, disposal, {"status": "CANCELLED"})
        _audit_step(conn, ctx, saved, source)
    return _response_of(engine, ctx.tenant_id, disposal_id)


def execute_disposal(engine: Engine, ctx: core.Ctx, disposal_id: str) -> dict:
    with engine.begin() as conn:
        disposal = _lock(conn, ctx.tenant_id, disposal_id)
        source = disposal["status"]
        assert_disposal_transition(source, "DISPOSED")
        settings = core.get_settings(conn, ctx.tenant_id)
        if settings["disposalRequireDistinctDisposer"] \
                and disposal["approvedByUserId"] == ctx.user_id:
            raise forbidden("A disposal cannot be carried out by the person who approved it")

        if disposal["componentId"]:
            component = repo.lock_component(conn, ctx.tenant_id, disposal["componentId"])
            _assert_awaiting(component)
            core.move_component(conn, ctx, component, "DISPOSED", event_type="DISPOSED",
                                ref_type="disposal", ref_id=disposal["id"],
                                reason=disposal["reasonCode"],
                                data={"disposalNumber": disposal["disposalNumber"]})
        else:
            unit = repo.lock_unit(conn, ctx.tenant_id, disposal["unitId"])
            _move_unit(conn, ctx, unit, "DISPOSED", "DISPOSED", disposal, disposal["reasonCode"])

        saved = repo.update_disposal(conn, disposal, {
            "status": "DISPOSED", "disposedByUserId": ctx.user_id, "disposedAt": db.now()})
        _audit_step(conn, ctx, saved, source)
    return _response_of(engine, ctx.tenant_id, disposal_id)


def _assert_awaiting(component: dict) -> None:
    if component["status"] != "DISPOSAL_PENDING":
        raise ApiError(409, f"Component is {component['status']}, not awaiting disposal")


def _restore_stock(conn, ctx, disposal: dict, outcome: str, reason: str) -> None:
    """Puts stock back after a refused or cancelled disposal. An item that has since
    expired goes to EXPIRED, never back to usable stock."""
    if not disposal["componentId"]:
        unit = repo.lock_unit(conn, ctx.tenant_id, disposal["unitId"])
        _move_unit(conn, ctx, unit, "REJECTED", "DISPOSAL_REJECTED", disposal, reason, outcome)
        return
    component = repo.lock_component(conn, ctx.tenant_id, disposal["componentId"])
    _assert_awaiting(component)
    previous = component["statusBeforeDisposal"]
    if not previous:
        raise ApiError(409, "The status before disposal is unknown; the component cannot be"
                            " restored")
    target = previous
    try:
        assert_disposal_restore_target(previous, previous, component["expiresAt"], db.now())
    except InvalidTransitionError as error:
        if error.target != "EXPIRED":
            raise
        target = "EXPIRED"
    core.move_component(conn, ctx, component, target, event_type="DISPOSAL_REJECTED",
                        ref_type="disposal", ref_id=disposal["id"], reason=reason,
                        data={"outcome": outcome, "disposalNumber": disposal["disposalNumber"]},
                        patch={"statusBeforeDisposal": None})


def _move_unit(conn, ctx, unit: dict, to: str, event_type: str, disposal: dict, reason: str,
               outcome: str | None = None) -> None:
    source = unit["status"]
    assert_unit_transition(source, to)
    repo.update_unit(conn, unit, {"status": to, "updatedByUserId": ctx.user_id})
    core.record_event(
        conn, ctx.tenant_id, unit_id=unit["id"], event_type=event_type, from_status=source,
        to_status=to, ref_type="disposal", ref_id=disposal["id"],
        data={"reason": reason, "outcome": outcome,
              "disposalNumber": disposal["disposalNumber"], "scope": "UNIT"},
        actor_user_id=ctx.user_id)
    core.audit(conn, ctx, "STATUS_CHANGE", "blood_bank_unit", unit["id"], {"status": source},
               {"status": to, "reason": reason})

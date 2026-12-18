"""Port of blood-bank-transfers.service.ts: bank-to-bank transfer inside one tenant.

NestJS does not implement cross-hospital transfer either (its service carries a TODO
assumption): both banks must belong to the caller's tenant, so tenant isolation is never
relaxed here.
"""

from datetime import datetime

from sqlalchemy.engine import Connection, Engine

from app.core.blood_bank import codes, core, db, http
from app.core.blood_bank.state_machine import assert_transfer_transition
from app.core.blood_bank.utils import date_range
from app.common.filters.errors import ApiError, not_found
from app.modules.blood_bank_expiry.service.blood_bank_expiry_service import record_expiry_event
from app.modules.blood_bank_transfers.repository import blood_bank_transfers_repository as repo
from app.modules.blood_bank_transfers.entity.blood_bank_transfers_entity import (
    CONFIG, ENTITY, IN_FLIGHT_STATUSES, SAME_BANK, TABLE)

def _item_response(item: dict, component: dict | None) -> dict:
    component = component or {}
    return {
        "id": item["id"],
        "componentId": item["componentId"],
        "componentNumber": component.get("componentNumber"),
        "componentCode": component.get("componentCode"),
        "bloodGroup": component.get("bloodGroup"),
        "expiresAt": db.iso(component.get("expiresAt")),
        "componentStatus": component.get("status"),
        "statusBeforeDispatch": item["statusBeforeDispatch"],
        "receivedAt": db.iso(item["receivedAt"]),
    }


def _response(transfer: dict, items: list) -> dict:
    return {
        **{k: transfer[k] for k in ("id", "transferNumber", "sourceBloodBankId",
                                    "destinationBloodBankId", "status", "reason",
                                    "requestedByUserId", "approvedByUserId")},
        "approvedAt": db.iso(transfer["approvedAt"]),
        "dispatchedByUserId": transfer["dispatchedByUserId"],
        "dispatchedAt": db.iso(transfer["dispatchedAt"]),
        "receivedByUserId": transfer["receivedByUserId"],
        "receivedAt": db.iso(transfer["receivedAt"]),
        "decisionReason": transfer["decisionReason"],
        "remarks": transfer["remarks"],
        "createdAt": db.iso(transfer["createdAt"]),
        "items": items,
    }


def _load_items(conn: Connection, tenant_id: str, transfer_ids: list) -> dict:
    """{transfer id: item responses}, oldest first."""
    if not transfer_ids:
        return {}
    items = repo.find_items(conn, tenant_id, transfer_ids)
    components = {c["id"]: c for c in repo.find_components(
        conn, tenant_id, [i["componentId"] for i in items])}
    grouped: dict = {}
    for item in items:
        grouped.setdefault(item["transferId"], []).append(
            _item_response(item, components.get(item["componentId"])))
    return grouped


def list_transfers(request, tenant_id: str, query: dict):
    where, params = [], {}
    for column in ("status", "sourceBloodBankId", "destinationBloodBankId"):
        if query.get(column):
            where.append(f't."{column}" = :{column}')
            params[column] = query[column]
    date_range('t."createdAt"', "created", query.get("from"), query.get("to"), where, params)
    with request.app.state.engine.connect() as conn:
        data, meta, links = http.list_page(conn, request, CONFIG, TABLE, tenant_id,
                                           where=tuple(where), params=params)
        items = _load_items(conn, tenant_id, [row["id"] for row in data])
    return [_response(row, items.get(row["id"], [])) for row in data], meta, links


def get(engine: Engine, tenant_id: str, transfer_id: str) -> dict:
    with engine.connect() as conn:
        transfer = repo.find_transfer(conn, tenant_id, transfer_id)
        if not transfer:
            raise not_found("Transfer not found")
        items = _load_items(conn, tenant_id, [transfer["id"]])
    return _response(transfer, items.get(transfer["id"], []))


def _insert_items(conn, tenant_id: str, transfer_id: str, component_ids: list) -> None:
    for component_id in component_ids:
        repo.insert_item(conn, {"tenantId": tenant_id, "transferId": transfer_id,
                                    "componentId": component_id})


def create(engine: Engine, ctx: core.Ctx, dto: dict) -> dict:
    source, destination = dto["sourceBloodBankId"], dto["destinationBloodBankId"]
    component_ids, reason = dto["componentIds"], dto.get("reason")
    if source == destination:
        raise http.bad_request(SAME_BANK)
    tenant = ctx.tenant_id
    with engine.begin() as conn:
        # Both lookups are tenant-scoped, so a bank of another tenant is 404.
        core.assert_blood_bank(conn, tenant, source, require_active=True)
        core.assert_blood_bank(conn, tenant, destination, require_active=True)
        if reason:
            core.require_master(conn, tenant, "TRANSFER_REASON", reason)
        _assert_transferable(conn, tenant, component_ids, source, None)
        number = codes.next_number(conn, tenant, "TRANSFER", "TRN")
        transfer = repo.insert_transfer(conn, {
            "tenantId": tenant, "transferNumber": number, "sourceBloodBankId": source,
            "destinationBloodBankId": destination, "status": "DRAFT", "reason": reason,
            "requestedByUserId": ctx.user_id, "remarks": dto.get("remarks"),
        })
        _insert_items(conn, tenant, transfer["id"], component_ids)
        core.audit(conn, ctx, "CREATE", ENTITY, transfer["id"], None, {
            "transferNumber": number, "status": "DRAFT", "sourceBloodBankId": source,
            "destinationBloodBankId": destination, "itemCount": len(component_ids)})
    return get(engine, tenant, transfer["id"])


def _lock(conn, tenant_id: str, transfer_id: str) -> dict:
    transfer = repo.find_transfer(conn, tenant_id, transfer_id, lock=True)
    if not transfer:
        raise not_found("Transfer not found")
    return transfer


def _assert_reason(conn, tenant_id: str, code: str | None) -> None:
    if code is not None:
        core.require_master(conn, tenant_id, "TRANSFER_REASON", code)
        return
    # An explicit null: TypeORM drops it from the lookup, so any reason master satisfies it.
    master = repo.find_any_transfer_reason_master(conn, tenant_id)
    if not master or not master["isActive"]:
        raise http.bad_request('TRANSFER_REASON "null" is not configured or is inactive')


def update(engine: Engine, ctx: core.Ctx, transfer_id: str, dto: dict) -> dict:
    tenant = ctx.tenant_id
    with engine.begin() as conn:
        transfer = _lock(conn, tenant, transfer_id)
        if transfer["status"] != "DRAFT":
            raise ApiError(409, "Only a draft transfer can be edited")
        changes = {}
        destination = dto.get("destinationBloodBankId")
        if destination:
            if destination == transfer["sourceBloodBankId"]:
                raise http.bad_request(SAME_BANK)
            core.assert_blood_bank(conn, tenant, destination, require_active=True)
            changes["destinationBloodBankId"] = destination
        if "reason" in dto:
            _assert_reason(conn, tenant, dto["reason"])
            changes["reason"] = dto["reason"]
        if "remarks" in dto:
            changes["remarks"] = dto["remarks"]
        component_ids = dto.get("componentIds")
        if component_ids:
            _assert_transferable(conn, tenant, component_ids, transfer["sourceBloodBankId"],
                                 transfer["id"])
            existing = repo.find_items_of(conn, tenant, transfer["id"])
            stale = [i["id"] for i in existing if i["componentId"] not in component_ids]
            if stale:
                # A draft carries no history yet, so dropped lines are removed outright; the
                # unique (transfer, component) index would otherwise block re-adding a bag.
                repo.delete_items(conn, stale)
            present = {i["componentId"] for i in existing}
            _insert_items(conn, tenant, transfer["id"],
                          [c for c in component_ids if c not in present])
        repo.update_transfer(conn, transfer, changes)
        core.audit(conn, ctx, "UPDATE", ENTITY, transfer["id"], {"status": transfer["status"]},
                   {"status": transfer["status"], "transferNumber": transfer["transferNumber"]})
    return get(engine, tenant, transfer_id)


def _start(conn, ctx: core.Ctx, transfer_id: str, to: str) -> dict:
    """The locked transfer, which may move to `to`."""
    transfer = _lock(conn, ctx.tenant_id, transfer_id)
    assert_transfer_transition(transfer["status"], to)
    return transfer


def _finish(conn, ctx: core.Ctx, transfer: dict, to: str, changes: dict | None = None) -> None:
    repo.update_transfer(conn, transfer, {**(changes or {}), "status": to})
    core.audit(conn, ctx, "STATUS_CHANGE", ENTITY, transfer["id"],
               {"status": transfer["status"]},
               {"status": to, "transferNumber": transfer["transferNumber"]})


def _items_of(conn, tenant_id: str, transfer_id: str) -> list:
    # Locks are taken in component id order so overlapping transfers cannot deadlock.
    return repo.find_items_by_component_order(conn, tenant_id, transfer_id)


def submit(engine: Engine, ctx: core.Ctx, transfer_id: str) -> dict:
    with engine.begin() as conn:
        transfer = _start(conn, ctx, transfer_id, "REQUESTED")
        items = _items_of(conn, ctx.tenant_id, transfer["id"])
        _assert_transferable(conn, ctx.tenant_id, [i["componentId"] for i in items],
                             transfer["sourceBloodBankId"], transfer["id"])
        _finish(conn, ctx, transfer, "REQUESTED")
    return get(engine, ctx.tenant_id, transfer_id)


def approve(engine: Engine, ctx: core.Ctx, transfer_id: str, remarks: str | None) -> dict:
    with engine.begin() as conn:
        transfer = _start(conn, ctx, transfer_id, "APPROVED")
        _finish(conn, ctx, transfer, "APPROVED", {
            "approvedByUserId": ctx.user_id, "approvedAt": db.now(), "decisionReason": remarks})
    return get(engine, ctx.tenant_id, transfer_id)


def reject(engine: Engine, ctx: core.Ctx, transfer_id: str, reason: str) -> dict:
    """Refuses a requested transfer, or a dispatched one the destination will not take;
    in the second case the items are still in flight and go back to the source bank."""
    with engine.begin() as conn:
        transfer = _start(conn, ctx, transfer_id, "REJECTED")
        if transfer["status"] in IN_FLIGHT_STATUSES:
            _return_items_to_source(conn, ctx, transfer, reason)
        _finish(conn, ctx, transfer, "REJECTED", {"decisionReason": reason})
    return get(engine, ctx.tenant_id, transfer_id)


def dispatch(engine: Engine, ctx: core.Ctx, transfer_id: str) -> dict:
    tenant = ctx.tenant_id
    with engine.begin() as conn:
        transfer = _start(conn, ctx, transfer_id, "DISPATCHED")
        now = db.now()
        for item in _items_of(conn, tenant, transfer["id"]):
            component = core.lock_component(conn, tenant, item["componentId"])
            # Re-validated under the lock: what was AVAILABLE when requested may since
            # have been reserved, quarantined, expired or claimed elsewhere.
            _assert_component_transferable(component, transfer["sourceBloodBankId"], now)
            _assert_not_in_flight_elsewhere(conn, tenant, component, transfer["id"])
            before = component["status"]
            core.move_component(
                conn, ctx, component, "TRANSFERRED", event_type="TRANSFER_DISPATCHED",
                ref_type="transfer", ref_id=transfer["id"], reason="Transfer dispatched",
                data={"transferNumber": transfer["transferNumber"],
                      "destinationBloodBankId": transfer["destinationBloodBankId"]})
            repo.update_item(conn, item, {"statusBeforeDispatch": before})
        _finish(conn, ctx, transfer, "DISPATCHED",
                {"dispatchedByUserId": ctx.user_id, "dispatchedAt": now})
    return get(engine, tenant, transfer_id)


def mark_in_transit(engine: Engine, ctx: core.Ctx, transfer_id: str) -> dict:
    with engine.begin() as conn:
        _finish(conn, ctx, _start(conn, ctx, transfer_id, "IN_TRANSIT"), "IN_TRANSIT")
    return get(engine, ctx.tenant_id, transfer_id)


def receive(engine: Engine, ctx: core.Ctx, transfer_id: str, dto: dict) -> dict:
    tenant, location = ctx.tenant_id, dto.get("storageLocationId")
    with engine.begin() as conn:
        # A second receive finds RECEIVED here and is refused with 409.
        transfer = _start(conn, ctx, transfer_id, "RECEIVED")
        now = db.now()
        items = _items_of(conn, tenant, transfer["id"])

        decisions: dict = {}
        for decision in dto.get("items") or []:
            if decision["componentId"] in decisions:
                raise http.bad_request("A component appears twice in the received items")
            decisions[decision["componentId"]] = decision["accept"]
        known = {item["componentId"] for item in items}
        if any(component_id not in known for component_id in decisions):
            raise http.bad_request("Received item is not part of this transfer")

        if location:
            found = repo.find_storage_location(conn, tenant, location,
                                           transfer["destinationBloodBankId"])
            if not found or found["status"] != "ACTIVE":
                raise http.bad_request("Storage location is not an active location of the"
                                       " destination blood bank")

        for item in items:
            component = core.lock_component(conn, tenant, item["componentId"])
            # Already expired in transit by the sweep: nothing left to receive.
            if component["status"] != "TRANSFERRED":
                continue
            accepted = decisions.get(item["componentId"], True)
            expired = component["expiresAt"] <= now
            reason = ("Expired on arrival" if expired else "Transfer received") if accepted \
                else "Refused on receipt; returned to source"
            patch = {"bloodBankId": transfer["destinationBloodBankId"],
                     "storageLocationId": location} if accepted \
                else {"bloodBankId": transfer["sourceBloodBankId"]}
            moved = core.move_component(
                conn, ctx, component, "EXPIRED" if expired else "AVAILABLE",
                event_type="TRANSFER_RECEIVED", ref_type="transfer", ref_id=transfer["id"],
                reason=reason, patch=patch,
                data={"transferNumber": transfer["transferNumber"], "accepted": accepted,
                      "expiredOnArrival": expired})
            if expired:
                record_expiry_event(conn, ctx.user_id, moved, "EXPIRED", "TRANSFERRED",
                                    "EXPIRED", "Expired on arrival")
            repo.update_item(conn, item, {"receivedAt": now if accepted else None})

        _finish(conn, ctx, transfer, "RECEIVED",
                {"receivedByUserId": ctx.user_id, "receivedAt": now})
    return get(engine, tenant, transfer_id)


def cancel(engine: Engine, ctx: core.Ctx, transfer_id: str) -> dict:
    # Dispatch is the point of no return: after it the state machine only offers
    # receive or reject, so cancel can never strand stock in flight.
    with engine.begin() as conn:
        _finish(conn, ctx, _start(conn, ctx, transfer_id, "CANCELLED"), "CANCELLED")
    return get(engine, ctx.tenant_id, transfer_id)


def _return_items_to_source(conn, ctx: core.Ctx, transfer: dict, decision: str) -> None:
    now = db.now()
    for item in _items_of(conn, ctx.tenant_id, transfer["id"]):
        component = core.lock_component(conn, ctx.tenant_id, item["componentId"])
        if component["status"] != "TRANSFERRED":
            continue
        expired = component["expiresAt"] <= now
        moved = core.move_component(
            conn, ctx, component, "EXPIRED" if expired else "AVAILABLE",
            event_type="TRANSFER_RECEIVED", ref_type="transfer", ref_id=transfer["id"],
            reason="Transfer rejected; returned to source",
            patch={"bloodBankId": transfer["sourceBloodBankId"]},
            data={"transferNumber": transfer["transferNumber"], "accepted": False,
                  "returnedToSource": True, "decision": decision})
        if expired:
            record_expiry_event(conn, ctx.user_id, moved, "EXPIRED", "TRANSFERRED", "EXPIRED",
                                "Expired while in transfer")


def _assert_transferable(conn, tenant_id: str, component_ids: list, source_bank: str,
                         exclude_transfer: str | None) -> None:
    """Request-time check (no lock): every component is free to leave the source bank."""
    components = repo.find_components(conn, tenant_id, component_ids)
    if len(components) != len(set(component_ids)):
        raise not_found("One or more blood components not found")
    now = db.now()
    for component in components:
        _assert_component_transferable(component, source_bank, now)
    claims = repo.claims_on(conn, tenant_id, component_ids, exclude_transfer)
    if claims:
        claimed = claims[0]["componentId"]
        number = next((c["componentNumber"] for c in components if c["id"] == claimed), claimed)
        raise ApiError(409, f"Component {number} is already in another open transfer")


def _assert_component_transferable(component: dict, source_bank: str, now: datetime) -> None:
    number = component["componentNumber"]
    if component["status"] != "AVAILABLE":
        raise ApiError(409, f"Component {number} is {component['status']}; only AVAILABLE stock"
                            " can be transferred")
    if component["bloodBankId"] != source_bank:
        raise ApiError(409, f"Component {number} is not held by the source blood bank")
    if component["expiresAt"] <= now:
        raise ApiError(409, f"Component {number} has expired")


def _assert_not_in_flight_elsewhere(conn, tenant_id: str, component: dict,
                                    transfer_id: str) -> None:
    other = repo.count_in_flight_elsewhere(conn, tenant_id, component["id"], transfer_id,
                                           IN_FLIGHT_STATUSES)
    if other > 0:
        raise ApiError(409, f"Component {component['componentNumber']} is already in another"
                            " open transfer")

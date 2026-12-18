"""Internal supply: requisitions from a fed pharmacy and dispatch notes from its godown or hub.

Port of PharmacyStockSupplyService.
"""

import math
from datetime import date, datetime
from decimal import Decimal
from uuid import UUID

from fastapi import Request
from sqlalchemy.engine import Engine

from app.core import clock
from app.core import pharmacy_supply_stock as stock
from app.core.activity import log_activity
from app.core.branches import resolve_scope
from app.common.filters.errors import ApiError, bad_request, not_found
from app.core.pharmacy_pdf import render_dispatch_note
from app.core.pharmacy_supply_stock import NEAR_EXPIRY_DAYS
from app.core.pharmacy_values import MISSING, js_round, next_code, num, stamp_utc, utc_today
from app.core.staff_notify import notify_staff
from app.modules.notifications.service.notifications_notices_service import pharmacy_stock_alert
from app.modules.pharmacy_stock_supply.repository import pharmacy_stock_supply_repository as repo
from app.modules.pharmacy_stock_supply.entity.pharmacy_stock_supply_entity import (
    ALLOWED_FROM, ITEM_TABLES, LIST_LIMIT, NONE, NOTE_RELATIONS, REQ_RELATIONS, STOCK_PERMISSION, SUPPLY_URL,
)

def _id(value) -> str | None:
    return None if value is None else str(value)


# --- Loading ------------------------------------------------------------------------------------

def _by_id(conn, table: str, ids) -> dict:
    """A joined relation: soft-deleted rows do not join."""
    ids = list({str(i) for i in ids if i})
    if not ids:
        return {}
    return {str(r["id"]): r for r in repo.find_by_ids(conn, table, ids)}


def _items(conn, kind: str, parent_ids: list) -> dict:
    column = ITEM_TABLES[kind][1]
    found = repo.find_items(conn, kind, [str(i) for i in parent_ids])
    medicines = _by_id(conn, "pharmacy_medicines", (i["medicineId"] for i in found))
    batches = _by_id(conn, "pharmacy_medicine_batches", (i["batchId"] for i in found)) \
        if kind == "note" else {}
    out: dict = {}
    for item in found:
        item["medicine"] = medicines.get(str(item["medicineId"]))
        if kind == "note":
            item["batch"] = batches.get(str(item["batchId"]))
        out.setdefault(str(item[column]), []).append(item)
    return out


def _attach(conn, found: list[dict], relations: dict) -> None:
    for name, (table, column) in relations.items():
        loaded = _by_id(conn, table, (r[column] for r in found))
        for record in found:
            record[name] = loaded.get(str(record[column]))


def _complete(conn, kind: str, found: list[dict]) -> list[dict]:
    items = _items(conn, kind, [r["id"] for r in found]) if found else {}
    for record in found:
        record["items"] = items.get(str(record["id"]), [])
    _attach(conn, found, REQ_RELATIONS if kind == "req" else NOTE_RELATIONS)
    return found


def _load(conn, tenant: str, kind: str, record_id, lock: bool = False) -> dict:
    found = repo.find_record(conn, tenant, kind, record_id, lock)
    if not found:
        raise not_found("Requisition not found" if kind == "req" else "Dispatch note not found")
    return _complete(conn, kind, [found])[0]


# --- Journal ------------------------------------------------------------------------------------

def _journal(value):
    """An entity as the audit trail holds it: numerics are text and Date objects are {}."""
    if isinstance(value, dict):
        return {k: _journal(v) for k, v in value.items() if v is not MISSING}
    if isinstance(value, list):
        return [_journal(v) for v in value]
    if isinstance(value, datetime):
        return {}
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, (Decimal, UUID)):
        return str(value)
    return value


def _log(conn, request: Request, user, action: str, entity: str, entity_id: str, old, new) -> None:
    log_activity(conn, request, user, action, entity, entity_id, _journal(old), _journal(new))


def _without_items(record: dict) -> dict:
    return {k: v for k, v in record.items() if k != "items"}


def _reload(conn, table: str, record: dict) -> dict:
    """The saved entity: its own columns as now stored, its relations as loaded."""
    stored = repo.find_stored(conn, table, record["id"])
    record.update(stored)
    return record


# --- Responses ----------------------------------------------------------------------------------

def _local(value):
    return None if value is None else clock.iso(value)


def _units(medicine: dict | None) -> dict:
    medicine = medicine or {}
    return {"salesUnitLabel": medicine.get("salesUnitLabel") or None,
            "purchaseUnitLabel": medicine.get("purchaseUnitLabel") or None,
            "unitsPerPurchaseUnit": max(1, num(medicine.get("unitsPerPurchaseUnit")) or 1)}


def _name(record: dict, *relations: str, default: str) -> str:
    for relation in relations:
        if record.get(relation):
            return record[relation]["name"]
    return default


def _remaining(item: dict) -> int:
    return max(0, (item["approvedQty"] or 0) - item["dispatchedQty"])


def requisition_response(record: dict) -> dict:
    items = []
    for item in record["items"]:
        medicine = item["medicine"]
        items.append({
            "id": _id(item["id"]), "medicineId": _id(item["medicineId"]),
            "medicineName": medicine["name"] if medicine else "Item",
            "medicineCode": medicine["code"] if medicine else None, **_units(medicine),
            "requestedQty": item["requestedQty"], "approvedQty": item["approvedQty"],
            "dispatchedQty": item["dispatchedQty"], "remainingQty": _remaining(item),
            "notes": item["notes"]})
    return {
        "id": _id(record["id"]), "code": record["code"], "status": record["status"],
        "pharmacyId": _id(record["pharmacyId"]),
        "pharmacyName": _name(record, "pharmacy", default="Pharmacy"),
        "branchId": _id(record["branchId"]), "sourceType": record["sourceType"],
        "sourceWarehouseId": _id(record["sourceWarehouseId"]),
        "sourcePharmacyId": _id(record["sourcePharmacyId"]),
        "sourceName": _name(record, "sourceWarehouse", "sourcePharmacy", default="Supplier"),
        "isAutoDraft": record["isAutoDraft"], "requiredBy": record["requiredBy"],
        "notes": record["notes"], "cancelReason": record["cancelReason"],
        "submittedAt": _local(record["submittedAt"]), "approvedAt": _local(record["approvedAt"]),
        "itemCount": len(items), "items": items,
        "createdAt": stamp_utc(record["createdAt"]), "updatedAt": stamp_utc(record["updatedAt"])}


def dispatch_response(note: dict) -> dict:
    items = []
    for item in note["items"]:
        medicine, batch = item["medicine"], item["batch"]
        items.append({
            "id": _id(item["id"]), "medicineId": _id(item["medicineId"]),
            "medicineName": medicine["name"] if medicine else "Item",
            "batchId": _id(item["batchId"]), "batchNo": batch["batchNo"] if batch else None,
            "expiryDate": batch["expiryDate"] if batch else None,
            "quantity": item["quantity"], "receivedQty": item["receivedQty"], **_units(medicine),
            "unitCost": num(item["unitCost"]), "discrepancyNote": item["discrepancyNote"],
            "requisitionItemId": _id(item["requisitionItemId"])})
    requisition = note.get("requisition")
    return {
        "id": _id(note["id"]), "code": note["code"], "kind": note["kind"],
        "status": note["status"], "sourceType": note["sourceType"],
        "sourceWarehouseId": _id(note["sourceWarehouseId"]),
        "sourcePharmacyId": _id(note["sourcePharmacyId"]),
        "sourceName": _name(note, "sourceWarehouse", "sourcePharmacy", default="Source"),
        "destinationType": note["destinationType"],
        "destinationWarehouseId": _id(note["destinationWarehouseId"]),
        "destinationPharmacyId": _id(note["destinationPharmacyId"]),
        "destinationName": _name(note, "destinationWarehouse", "destinationPharmacy",
                                 default="Destination"),
        "requisitionId": _id(note["requisitionId"]),
        "requisitionCode": requisition["code"] if requisition else None,
        "totalQty": note["totalQty"], "totalValue": num(note["totalValue"]),
        "notes": note["notes"], "cancelReason": note["cancelReason"],
        "dispatchedAt": _local(note["dispatchedAt"]), "receivedAt": _local(note["receivedAt"]),
        "updatedAt": stamp_utc(note["updatedAt"]), "items": items}


# --- Access -------------------------------------------------------------------------------------

def _visibility(conn, user) -> dict:
    scope = resolve_scope(conn, user)
    posted = [str(r["warehouseId"]) for r in repo.posted_warehouses(conn, user.tenant_id, user.id)]
    return {"all": scope.tenant_wide or stock.may_manage_locations(conn, user),
            "branches": [str(b) for b in scope.branch_ids] or [NONE], "posted": posted or [NONE]}


def _operator(conn, user, end: tuple) -> None:
    kind, place = end
    check = stock.assert_warehouse_operator if kind == "warehouse" else stock.assert_pharmacy_operator
    check(conn, user, place)


def _source(record: dict) -> tuple:
    column = "sourceWarehouseId" if record["sourceType"] == "warehouse" else "sourcePharmacyId"
    return record["sourceType"], _id(record[column])


def _destination(note: dict) -> tuple:
    kind = note["destinationType"]
    column = "destinationWarehouseId" if kind == "warehouse" else "destinationPharmacyId"
    return kind, _id(note[column])


def _either(first, second) -> None:
    """Passes if either check does; otherwise the first one's refusal."""
    try:
        first()
    except ApiError as refused:
        try:
            second()
        except ApiError:
            raise refused from None


def _requester_or_source(conn, user, record: dict) -> None:
    _either(lambda: stock.assert_pharmacy_operator(conn, user, record["pharmacyId"]),
            lambda: _operator(conn, user, _source(record)))


def _see_requisition(conn, user, record: dict) -> None:
    if not _visibility(conn, user)["all"]:
        _requester_or_source(conn, user, record)


def _see_dispatch(conn, user, note: dict) -> None:
    if not _visibility(conn, user)["all"]:
        _either(lambda: _operator(conn, user, _source(note)),
                lambda: _operator(conn, user, _destination(note)))


# --- Lookups and rules --------------------------------------------------------------------------

def _pharmacy(conn, tenant: str, place) -> dict:
    found = repo.find_pharmacy(conn, tenant, place)
    if not found:
        raise not_found("Pharmacy not found")
    return found


def _warehouse(conn, tenant: str, place) -> dict:
    found = repo.find_warehouse(conn, tenant, place)
    if not found:
        raise not_found("Warehouse not found")
    return found


def _parent(pharmacy: dict) -> tuple | None:
    """stockParentOf."""
    if pharmacy["stockMode"] != "fed":
        return None
    if pharmacy["warehouseId"]:
        return "warehouse", _id(pharmacy["warehouseId"])
    if pharmacy["parentPharmacyId"]:
        return "pharmacy", _id(pharmacy["parentPharmacyId"])
    return None


def _active_source(conn, tenant: str, end: tuple) -> None:
    kind, place = end
    if kind == "warehouse":
        warehouse = _warehouse(conn, tenant, place)
        if not warehouse["isActive"]:
            raise bad_request(f"{warehouse['name']} is not active.")
        return
    hub = _pharmacy(conn, tenant, place)
    if not hub["isActive"]:
        raise bad_request(f"{hub['name']} is not active.")
    if hub["stockMode"] != "hub":
        raise bad_request(f"{hub['name']} does not supply other pharmacies.")


def _enabled(conn, tenant: str) -> None:
    if stock.supply_mode(conn, tenant) == "off":
        raise bad_request("Warehouse management is off: pharmacies buy their own stock, so there"
                          " is no internal supply.")


def _assert_medicines(conn, tenant: str, ids: list) -> None:
    unique = list({str(i).lower() for i in ids})
    found = repo.find_active_medicines(conn, tenant, unique)
    if len(found) != len(set(str(i) for i in ids)):
        raise bad_request("Every item must be an active medicine.")


def _assert_action(status: str, action: str) -> None:
    allowed, verb = ALLOWED_FROM[action]
    if status not in allowed:
        raise bad_request(f"A {status.lower()} requisition cannot be {verb}.")


def _merge(items: list) -> list[dict]:
    """mergeRequisitionLines: one line per medicine."""
    if not items:
        raise bad_request("Add at least one item to the requisition.")
    merged: dict = {}
    for item in items:
        quantity = math.trunc(item["requestedQty"])
        note = (item.get("notes") or "").strip()
        existing = merged.get(item["medicineId"])
        if existing:
            existing["requestedQty"] += quantity
            if note:
                existing["notes"] = "; ".join(x for x in (existing["notes"], note) if x)
        else:
            merged[item["medicineId"]] = {"medicineId": item["medicineId"],
                                          "requestedQty": quantity, "notes": note or None}
    return list(merged.values())


def _status_after(items: list) -> str:
    if sum(_remaining(i) for i in items) == 0:
        return "Fulfilled"
    return "Partially Dispatched" if sum(i["dispatchedQty"] for i in items) > 0 else "Approved"


def _trimmed(value) -> str | None:
    return (value or "").strip() or None


def _insert_lines(conn, tenant: str, requisition_id: str, lines: list) -> None:
    for line in lines:
        repo.insert(conn, "pharmacy_requisition_items", tenantId=tenant, requisitionId=requisition_id,
               medicineId=line["medicineId"], requestedQty=line["requestedQty"],
               approvedQty=None, dispatchedQty=0, notes=line["notes"])


def _save_progress(conn, requisition: dict) -> None:
    for item in requisition["items"]:
        repo.update(conn, "pharmacy_requisition_items", item["id"],
               approvedQty=item["approvedQty"], dispatchedQty=item["dispatchedQty"])
    requisition["status"] = _status_after(requisition["items"])
    repo.update(conn, "pharmacy_requisitions", requisition["id"], status=requisition["status"])


# --- Notices ------------------------------------------------------------------------------------

def _summary(lines: list) -> str:
    """summariseLines: [(medicine or None, qty)]."""
    by_name: dict = {}
    for medicine, quantity in lines:
        name = ((medicine or {}).get("name") or "").strip() or "an item"
        by_name[name] = by_name.get(name, 0) + (quantity or 0)
    parts = [f"{name} × {quantity}" for name, quantity in by_name.items()]
    if len(parts) <= 3:
        return ", ".join(parts) or "no items"
    return f"{', '.join(parts[:3])} and {len(parts) - 3} more"


def _audience(conn, tenant: str, end: tuple) -> dict:
    kind, place = end
    if kind == "warehouse":
        posted = [str(r["userId"]) for r in repo.warehouse_staff(conn, tenant, place)]
        if posted:
            return {"user_ids": posted, "permission_slugs": (), "branch_id": None}
        table = "pharmacy_warehouses"
        deleted = ""
    else:
        table = "pharmacy_locations"
        deleted = ' AND "deletedAt" IS NULL'
    found = repo.place_branch(conn, tenant, table, place, deleted)
    return {"user_ids": [], "permission_slugs": [STOCK_PERMISSION],
            "branch_id": _id(found["branchId"]) if found else None}


def _source_name(requisition: dict) -> str:
    return _name(requisition, "sourceWarehouse", "sourcePharmacy", default="the supplying store")


def _notify_submitted(engine: Engine, user, record_id: str) -> None:
    with engine.connect() as conn:
        requisition = _load(conn, user.tenant_id, "req", record_id)
        audience = _audience(conn, user.tenant_id, _source(requisition))
    asked = _summary([(i["medicine"], i["requestedQty"]) for i in requisition["items"]])
    by = f", needed by {requisition['requiredBy']}" if requisition["requiredBy"] else ""
    pharmacy = _name(requisition, "pharmacy", default="A pharmacy")
    notify_staff(
        engine, user.tenant_id, "staff_pharmacy_requisition", actor_user_id=user.id,
        title="Requisition to approve",
        message=f"{pharmacy} asked {_source_name(requisition)} for {asked} "
                f"({requisition['code']}){by}.",
        entity_type="pharmacy_requisition", entity_id=record_id, action_label="Review requisition",
        action_url=SUPPLY_URL, kind="warning", **audience)


def _notify_decided(engine: Engine, user, record_id: str, approved: bool,
                    include_source: bool = False) -> None:
    with engine.connect() as conn:
        requisition = _load(conn, user.tenant_id, "req", record_id)
        source = _audience(conn, user.tenant_id, _source(requisition)) if include_source else None
    requester = _id(requisition["submittedBy"] or requisition["createdBy"])
    side = ({"user_ids": [requester], "permission_slugs": (), "branch_id": None} if requester else
            {"user_ids": [], "permission_slugs": [STOCK_PERMISSION],
             "branch_id": _id(requisition["branchId"])})
    pharmacy = _name(requisition, "pharmacy", default="the pharmacy")
    if approved:
        given = _summary([(i["medicine"], i["approvedQty"] or 0) for i in requisition["items"]])
        message = (f"{_source_name(requisition)} approved {requisition['code']} for {pharmacy}: "
                   f"{given}. The stock follows on a dispatch note.")
    else:
        why = f": {requisition['cancelReason']}" if requisition["cancelReason"] else ""
        message = (f"{requisition['code']} ({pharmacy} from {_source_name(requisition)})"
                   f" was cancelled{why}.")
    for audience in [side] + ([source] if source else []):
        notify_staff(
            engine, user.tenant_id, "staff_pharmacy_requisition", actor_user_id=user.id,
            title="Requisition approved" if approved else "Requisition cancelled", message=message,
            entity_type="pharmacy_requisition", entity_id=record_id,
            action_label="Open requisition", action_url=SUPPLY_URL,
            kind="success" if approved else "warning", **audience)


def _notify_dispatch(engine: Engine, user, note_id: str, step: str) -> None:
    with engine.connect() as conn:
        note = _load(conn, user.tenant_id, "note", note_id)
        sender = _id(note["dispatchedBy"])
        short = sum(max(0, i["quantity"] - (i["receivedQty"] or 0)) for i in note["items"])
        if step != "received":
            audience = _audience(conn, user.tenant_id, _destination(note))
        elif sender:
            audience = {"user_ids": [sender], "permission_slugs": (), "branch_id": None}
        else:
            audience = _audience(conn, user.tenant_id, _source(note))
    origin = _name(note, "sourceWarehouse", "sourcePharmacy", default="the source")
    target = _name(note, "destinationWarehouse", "destinationPharmacy", default="the destination")
    what = _summary([(i["medicine"], i["quantity"]) for i in note["items"]])
    against = f" against {note['requisition']['code']}" if note.get("requisition") else ""
    kind = "info"
    if step == "received":
        title = "Dispatch received short" if short > 0 else "Dispatch received"
        gap = f" — {short} unit(s) short" if short > 0 else ""
        message = f"{target} received {note['code']}{against} ({what}){gap}."
        kind = "warning" if short > 0 else "success"
    elif step == "dispatched":
        title = "Stock on its way"
        message = (f"{origin} dispatched {note['code']}{against} to {target}: {what}."
                   " Receive it when it arrives.")
    else:
        audience["user_ids"] = audience["user_ids"] + [sender or ""]
        title = "Dispatch called back"
        why = f": {note['cancelReason']}" if note["cancelReason"] else ""
        message = (f"{origin} called back {note['code']}{against} to {target} ({what}){why}."
                   " It is no longer coming.")
        kind = "warning"
    notify_staff(
        engine, user.tenant_id, "staff_stock_transfer", actor_user_id=user.id, title=title,
        message=message, entity_type="pharmacy_dispatch_note", entity_id=note_id,
        action_label="Receive dispatch" if step == "dispatched" else "Open dispatch",
        action_url=SUPPLY_URL, kind=kind, **audience)


def _send_alerts(engine: Engine, tenant: str, alerts: list) -> None:
    for alert in alerts:
        pharmacy_stock_alert(engine, tenant, **alert)


# --- Requisitions -------------------------------------------------------------------------------

def list_requisitions(engine: Engine, user, query: dict) -> list:
    with engine.connect() as conn:
        visibility = _visibility(conn, user)
        found = repo.list_requisitions(conn, user.tenant_id, query, visibility, LIST_LIMIT)
        return [requisition_response(r) for r in _complete(conn, "req", found)]


def get_requisition(engine: Engine, user, record_id: str) -> dict:
    with engine.connect() as conn:
        record = _load(conn, user.tenant_id, "req", record_id)
        _see_requisition(conn, user, record)
        return requisition_response(record)


def create_requisition(engine: Engine, request: Request, user, body: dict,
                       auto: bool = False) -> dict:
    tenant = user.tenant_id
    with engine.begin() as conn:
        _enabled(conn, tenant)
    lines = _merge(body["items"])
    submit = body.get("submit") is True
    with engine.begin() as conn:
        pharmacy = _pharmacy(conn, tenant, body["pharmacyId"])
        stock.assert_pharmacy_operator(conn, user, pharmacy["id"])
        source = _parent(pharmacy)
        if not source:
            raise bad_request(f"{pharmacy['name']} buys its own stock and has no godown or hub to ask.")
        if body.get("sourceWarehouseId"):
            source = _chosen_godown(conn, tenant, pharmacy, body["sourceWarehouseId"])
        _active_source(conn, tenant, source)
        _assert_medicines(conn, tenant, [line["medicineId"] for line in lines])
        values = {
            "tenantId": tenant, "code": f"REQ-{next_code(conn, tenant, 'REQ'):06d}",
            "pharmacyId": _id(pharmacy["id"]), "branchId": _id(pharmacy["branchId"]),
            "sourceType": source[0],
            "sourceWarehouseId": source[1] if source[0] == "warehouse" else None,
            "sourcePharmacyId": source[1] if source[0] == "pharmacy" else None,
            "status": "Submitted" if submit else "Draft", "isAutoDraft": auto,
            "requiredBy": body.get("requiredBy"), "notes": _trimmed(body.get("notes")),
            "createdBy": user.id, "submittedBy": user.id if submit else None,
            "submittedAt": clock.now_local() if submit else None}
        record_id = repo.insert(conn, "pharmacy_requisitions", **values)
        _insert_lines(conn, tenant, record_id, lines)
        stored = repo.find_stored(conn, "pharmacy_requisitions", record_id)
        saved = stored | values | {"id": record_id}
        saved |= {k: stored[k] for k in ("createdAt", "updatedAt", "deletedAt")}
        _log(conn, request, user, "CREATE", "pharmacy_requisition", record_id, None, saved)
    if submit:
        _notify_submitted(engine, user, record_id)
    return get_requisition(engine, user, record_id)


def _chosen_godown(conn, tenant: str, pharmacy: dict, warehouse_id) -> tuple:
    if stock.supply_mode(conn, tenant) != "godown":
        raise bad_request("Warehouse management runs a hub: a requisition goes to the hub, not a"
                          " godown.")
    warehouse = _warehouse(conn, tenant, warehouse_id)
    if warehouse["branchId"] and warehouse["branchId"] != pharmacy["branchId"]:
        raise bad_request(f"{warehouse['name']} belongs to another branch. Ask a central godown or"
                          " one of this branch.")
    return "warehouse", _id(warehouse["id"])


def update_requisition(engine: Engine, request: Request, user, record_id: str, body: dict) -> dict:
    tenant = user.tenant_id
    lines = _merge(body["items"])
    with engine.begin() as conn:
        record = _load(conn, tenant, "req", record_id, lock=True)
        stock.assert_pharmacy_operator(conn, user, record["pharmacyId"])
        _assert_action(record["status"], "edit")
        _assert_medicines(conn, tenant, [line["medicineId"] for line in lines])
        before = dict(record)
        repo.delete_requisition_items(conn, tenant, record_id)
        _insert_lines(conn, tenant, record_id, lines)
        repo.update(conn, "pharmacy_requisitions", record_id, requiredBy=body.get("requiredBy"),
               notes=_trimmed(body.get("notes")))
        saved = _reload(conn, "pharmacy_requisitions", _without_items(record))
        _log(conn, request, user, "UPDATE", "pharmacy_requisition", record_id, before, saved)
    return get_requisition(engine, user, record_id)


def submit_requisition(engine: Engine, request: Request, user, record_id: str) -> dict:
    with engine.begin() as conn:
        record = _load(conn, user.tenant_id, "req", record_id, lock=True)
        stock.assert_pharmacy_operator(conn, user, record["pharmacyId"])
        _assert_action(record["status"], "submit")
        before = dict(record)
        repo.update(conn, "pharmacy_requisitions", record_id, status="Submitted", submittedBy=user.id,
               submittedAt=clock.now_local())
        saved = _reload(conn, "pharmacy_requisitions", _without_items(record))
        _log(conn, request, user, "UPDATE", "pharmacy_requisition", record_id, before, saved)
    _notify_submitted(engine, user, record_id)
    return get_requisition(engine, user, record_id)


def approve_requisition(engine: Engine, request: Request, user, record_id: str,
                        body: dict) -> dict:
    with engine.begin() as conn:
        record = _load(conn, user.tenant_id, "req", record_id, lock=True)
        _operator(conn, user, _source(record))
        _assert_action(record["status"], "approve")
        decided = {line["itemId"]: line["approvedQty"] for line in body.get("items") or []}
        for item_id in decided:
            if not any(str(i["id"]) == item_id for i in record["items"]):
                raise bad_request("An approved line is not on this requisition.")
        before = _without_items(record)
        for item in record["items"]:
            approved = math.trunc(decided.get(str(item["id"]), item["requestedQty"]))
            if approved < 0 or approved > item["requestedQty"]:
                name = item["medicine"]["name"] if item["medicine"] else "an item"
                raise bad_request(f"Approve between 0 and {item['requestedQty']} for {name}.")
            item["approvedQty"] = approved
        for item in record["items"]:
            repo.update(conn, "pharmacy_requisition_items", item["id"], approvedQty=item["approvedQty"])
        repo.update(conn, "pharmacy_requisitions", record_id,
               status=_status_after(record["items"]), approvedBy=user.id,
               approvedAt=clock.now_local())
        saved = _reload(conn, "pharmacy_requisitions", record)
        _log(conn, request, user, "UPDATE", "pharmacy_requisition", record_id, before, saved)
    _notify_decided(engine, user, record_id, approved=True)
    return get_requisition(engine, user, record_id)


def cancel_requisition(engine: Engine, request: Request, user, record_id: str,
                       reason: str) -> dict:
    if not reason.strip():
        raise bad_request("Say why the requisition is being cancelled.")
    with engine.begin() as conn:
        record = _load(conn, user.tenant_id, "req", record_id, lock=True)
        _requester_or_source(conn, user, record)
        _assert_action(record["status"], "cancel")
        was_draft = record["status"] == "Draft"
        if repo.in_transit_against(conn, user.tenant_id, record_id):
            raise bad_request("A dispatch against this requisition is still on its way. Receive or"
                              " call it back first.")
        before = _without_items(record)
        repo.update(conn, "pharmacy_requisitions", record_id, status="Cancelled",
               cancelReason=reason.strip()[:500])
        saved = _reload(conn, "pharmacy_requisitions", _without_items(record))
        _log(conn, request, user, "UPDATE", "pharmacy_requisition", record_id, before, saved)
    _notify_decided(engine, user, record_id, approved=False, include_source=not was_draft)
    return get_requisition(engine, user, record_id)


def suggest_requisition(engine: Engine, request: Request, user, pharmacy_id: str) -> dict | None:
    tenant = user.tenant_id
    with engine.begin() as conn:
        _enabled(conn, tenant)
        pharmacy = _pharmacy(conn, tenant, pharmacy_id)
        stock.assert_pharmacy_operator(conn, user, pharmacy["id"])
        if not _parent(pharmacy):
            raise bad_request(f"{pharmacy['name']} buys its own stock; raise a purchase instead.")
        suggestions = _reorder_at(conn, tenant, ("pharmacy", _id(pharmacy["id"])))
    if not suggestions:
        return None
    return create_requisition(engine, request, user, {
        "pharmacyId": _id(pharmacy["id"]), "notes": "Drafted from reorder levels.",
        "items": [{"medicineId": s["medicineId"], "requestedQty": s["suggestedQty"]}
                  for s in suggestions]}, auto=True)


def _reorder_at(conn, tenant: str, end: tuple) -> list[dict]:
    kind, place = end
    balances = repo.stock_balances(conn, tenant, kind, place)
    ids = list({str(b["medicineId"]) for b in balances})
    if not ids:
        return []
    medicines = repo.active_medicines(conn, tenant, ids)
    held: dict = {}
    for balance in balances:
        entry = held.setdefault(str(balance["medicineId"]),
                                {"onHand": 0, "reorder": None, "max": None})
        entry["onHand"] += int(num(balance["stockQty"]))
        if balance["reorderLevel"] is not None:
            entry["reorder"] = int(num(balance["reorderLevel"]))
        if balance["maxStockLevel"] is not None:
            entry["max"] = int(num(balance["maxStockLevel"]))
    coming = {str(r["medicineId"]): int(num(r["qty"]))
              for r in repo.in_transit_quantities(conn, tenant, kind, place)}
    ordered: dict = {}
    if kind == "pharmacy":
        for line in repo.open_requisition_lines(conn, tenant, place):
            owed = (line["requestedQty"] - line["dispatchedQty"]
                    if line["approvedQty"] is None else _remaining(line))
            key = str(line["medicineId"])
            ordered[key] = ordered.get(key, 0) + max(0, owed)
    out = []
    for medicine in medicines:
        key = str(medicine["id"])
        entry = held[key]
        level = (entry["reorder"] if entry["reorder"] is not None
                 else int(num(medicine["reorderLevel"])))
        ceiling = entry["max"] if entry["max"] is not None else int(num(medicine["maxStockLevel"]))
        reorder = max(0, level)
        position = entry["onHand"] + coming.get(key, 0) + ordered.get(key, 0)
        if reorder <= 0 or position > reorder:
            continue
        target = ceiling if ceiling > reorder else reorder * 2
        out.append({"medicineId": key, "onHand": entry["onHand"], "reorderLevel": level,
                    "suggestedQty": max(1, target - position), "medicine": medicine})
    return out


# --- Dispatch notes -----------------------------------------------------------------------------

def list_dispatch_notes(engine: Engine, user, query: dict) -> list:
    with engine.connect() as conn:
        visibility = _visibility(conn, user)
        found = repo.list_dispatch_notes(conn, user.tenant_id, query, visibility, LIST_LIMIT)
        return [dispatch_response(n) for n in _complete(conn, "note", found)]


def get_dispatch_note(engine: Engine, user, note_id: str) -> dict:
    with engine.connect() as conn:
        note = _load(conn, user.tenant_id, "note", note_id)
        _see_dispatch(conn, user, note)
        return dispatch_response(note)


def _plan(conn, tenant: str, body: dict) -> dict:
    kind = body.get("kind") or "supply"
    items = body.get("items") or []
    if body.get("requisitionId"):
        return _plan_requisition(conn, tenant, body["requisitionId"], kind, items)
    if not items:
        raise bad_request("Add at least one item to dispatch.")
    lines = [{"medicineId": i["medicineId"], "quantity": math.trunc(i["quantity"]),
              "batchId": i.get("batchId"), "item": None} for i in items]
    _assert_medicines(conn, tenant, [line["medicineId"] for line in lines])
    plan = {"kind": kind, "requisition": None, "lines": lines}
    if kind == "return":
        if not body.get("sourcePharmacyId"):
            raise bad_request("Name the pharmacy sending stock back.")
        pharmacy = _pharmacy(conn, tenant, body["sourcePharmacyId"])
        parent = _parent(pharmacy)
        if not parent:
            raise bad_request(f"{pharmacy['name']} has no godown or hub to return stock to.")
        _active_source(conn, tenant, parent)
        return plan | {"source": ("pharmacy", _id(pharmacy["id"])), "destination": parent}
    warehouse, hub = body.get("sourceWarehouseId"), body.get("sourcePharmacyId")
    if bool(warehouse) == bool(hub):
        raise bad_request("Send from one godown or one hub pharmacy.")
    if not body.get("destinationPharmacyId"):
        raise bad_request("Name the pharmacy receiving this stock.")
    destination = _pharmacy(conn, tenant, body["destinationPharmacyId"])
    source = ("warehouse", warehouse) if warehouse else ("pharmacy", hub)
    _active_source(conn, tenant, source)
    if _parent(destination) != (source[0], source[1].lower()):
        raise bad_request(f"{destination['name']} is not supplied from there. A godown or hub sends"
                          " only to the pharmacies it supplies.")
    return plan | {"source": source, "destination": ("pharmacy", _id(destination["id"]))}


def _plan_requisition(conn, tenant: str, requisition_id, kind: str, items: list) -> dict:
    if kind != "supply":
        raise bad_request("A return is not sent against a requisition.")
    requisition = _load(conn, tenant, "req", requisition_id, lock=True)
    _assert_action(requisition["status"], "dispatch")
    source = _source(requisition)
    _active_source(conn, tenant, source)
    owed_on = requisition["items"]
    if items:
        lines = []
        for item in items:
            medicine = item["medicineId"].lower()
            found = next((r for r in owed_on if str(r["id"]) == item.get("requisitionItemId")), None) \
                or next((r for r in owed_on if str(r["medicineId"]) == medicine), None)
            if not found or str(found["medicineId"]) != medicine:
                raise bad_request("Each dispatched item must be on the requisition.")
            lines.append({"medicineId": item["medicineId"],
                          "quantity": math.trunc(item["quantity"]),
                          "batchId": item.get("batchId"), "item": found})
    else:
        lines = [{"medicineId": str(r["medicineId"]), "quantity": _remaining(r), "batchId": None,
                  "item": r} for r in owed_on if _remaining(r) > 0]
    owed: dict = {}
    for line in lines:
        key = str(line["item"]["id"])
        owed[key] = owed.get(key, 0) + line["quantity"]
    for key, quantity in owed.items():
        item = next(r for r in owed_on if str(r["id"]) == key)
        if quantity > _remaining(item):
            name = item["medicine"]["name"] if item["medicine"] else "an item"
            raise bad_request(f"Only {_remaining(item)} of {name} is still owed on"
                              f" {requisition['code']}.")
    if not lines:
        raise bad_request("Nothing is still owed on this requisition.")
    return {"kind": kind, "source": source, "requisition": requisition, "lines": lines,
            "destination": ("pharmacy", _id(requisition["pharmacyId"]))}


def create_dispatch_note(engine: Engine, request: Request, user, body: dict) -> dict:
    tenant = user.tenant_id
    with engine.begin() as conn:
        _enabled(conn, tenant)
    alerts: list = []
    with engine.begin() as conn:
        plan = _plan(conn, tenant, body)
        source, destination, requisition = plan["source"], plan["destination"], plan["requisition"]
        _operator(conn, user, source)
        code = f"DSP-{next_code(conn, tenant, 'DSP'):06d}"
        notes = _trimmed(body.get("notes"))
        values = {
            "tenantId": tenant, "code": code, "kind": plan["kind"], "sourceType": source[0],
            "sourceWarehouseId": source[1] if source[0] == "warehouse" else None,
            "sourcePharmacyId": source[1] if source[0] == "pharmacy" else None,
            "destinationType": destination[0],
            "destinationWarehouseId": destination[1] if destination[0] == "warehouse" else None,
            "destinationPharmacyId": destination[1] if destination[0] == "pharmacy" else None,
            "requisitionId": _id(requisition["id"]) if requisition else None,
            "status": "In Transit", "notes": notes, "dispatchedBy": user.id,
            "dispatchedAt": clock.now_local()}
        note_id = repo.insert(conn, "pharmacy_dispatch_notes", **values)
        location = stock.resolve_location(conn, tenant, *source)
        total, worth = 0, 0.0
        for line in plan["lines"]:
            batches = stock.allocate_supply(conn, tenant, line["medicineId"], line["quantity"],
                                            location, line["batchId"])
            for batch in batches:
                stock.move(
                    conn, user, alerts, medicine_id=line["medicineId"], batch_id=batch["batchId"],
                    location=location, delta=-batch["qty"], kind="Stock Out",
                    reason="Returned to supplying godown or hub" if plan["kind"] == "return"
                    else "Dispatched to pharmacy",
                    notes=notes, reference_id=note_id, reference_code=code,
                    source_pharmacy=values["sourcePharmacyId"],
                    destination_pharmacy=values["destinationPharmacyId"])
                repo.insert(conn, "pharmacy_dispatch_note_items", tenantId=tenant,
                       dispatchNoteId=note_id, medicineId=line["medicineId"],
                       batchId=batch["batchId"],
                       requisitionItemId=_id(line["item"]["id"]) if line["item"] else None,
                       quantity=batch["qty"], receivedQty=None, unitCost=batch["unitCost"],
                       discrepancyNote=None)
                total += batch["qty"]
                worth += batch["qty"] * batch["unitCost"]
            if line["item"]:
                line["item"]["dispatchedQty"] += line["quantity"]
        worth = js_round(worth * 100) / 100
        repo.update(conn, "pharmacy_dispatch_notes", note_id, totalQty=total, totalValue=worth)
        if requisition:
            _save_progress(conn, requisition)
        stored = repo.find_stored(conn, "pharmacy_dispatch_notes", note_id)
        saved = stored | values | {"id": note_id}
        saved |= {k: stored[k] for k in ("createdAt", "updatedAt", "deletedAt")}
        saved |= {"totalQty": total, "totalValue": int(worth) if worth.is_integer() else worth}
        _log(conn, request, user, "CREATE", "pharmacy_dispatch_note", note_id, None, saved)
    _send_alerts(engine, tenant, alerts)
    _notify_dispatch(engine, user, note_id, "dispatched")
    return get_dispatch_note(engine, user, note_id)


def _received(items: list, received: list) -> list[dict]:
    """resolveReceivedLines."""
    by_id = {r["itemId"]: r for r in received}
    known = {str(i["id"]) for i in items}
    if any(r["itemId"] not in known for r in received):
        raise bad_request("A received line is not on this dispatch note.")
    out = []
    for item in items:
        given = by_id.get(str(item["id"]))
        sent = item["quantity"]
        arrived = sent if given is None else math.trunc(given["receivedQty"])
        if arrived < 0:
            raise bad_request("Received quantity cannot be negative.")
        if arrived > sent:
            raise bad_request(f"{sent} unit(s) were dispatched; {arrived} cannot have arrived.")
        short = sent - arrived
        note = _trimmed((given or {}).get("discrepancyNote"))
        if short > 0 and not note:
            raise bad_request(f"{short} unit(s) are short on a line. Say what happened to them"
                              " before this can be received.")
        out.append({"item": item, "arrived": arrived, "short": short, "note": note})
    return out


def receive_dispatch_note(engine: Engine, request: Request, user, note_id: str,
                          body: dict) -> dict:
    tenant = user.tenant_id
    alerts: list = []
    with engine.begin() as conn:
        note = _load(conn, tenant, "note", note_id, lock=True)
        _operator(conn, user, _destination(note))
        if note["status"] != "In Transit":
            raise bad_request(f"This dispatch note is already {note['status'].lower()}.")
        lines = _received(note["items"], body.get("items") or [])
        destination = stock.resolve_location(conn, tenant, *_destination(note))
        before = _without_items(note)
        for line in lines:
            item = line["item"]
            moved = {"medicine_id": _id(item["medicineId"]), "batch_id": _id(item["batchId"]),
                     "location": destination, "reference_id": note_id,
                     "reference_code": note["code"]}
            stock.move(
                conn, user, alerts, delta=line["arrived"], kind="Stock In",
                reason="Return received from pharmacy" if note["kind"] == "return"
                else "Dispatch received",
                notes=line["note"] if line["note"] is not None else note["notes"],
                source_pharmacy=_id(note["sourcePharmacyId"]),
                destination_pharmacy=_id(note["destinationPharmacyId"]), **moved)
            if line["short"] > 0:
                stock.shortfall(conn, user, alerts, qty=line["short"], note=line["note"] or "",
                                **moved)
            repo.update(conn, "pharmacy_dispatch_note_items", item["id"], receivedQty=line["arrived"],
                   discrepancyNote=line["note"][:500] if line["note"] else None)
        repo.update(conn, "pharmacy_dispatch_notes", note_id, status="Received", receivedBy=user.id,
               receivedAt=clock.now_local())
        _log(conn, request, user, "UPDATE", "pharmacy_dispatch_note", note_id, before,
             _saved_note(conn, note))
    _send_alerts(engine, tenant, alerts)
    _notify_dispatch(engine, user, note_id, "received")
    return get_dispatch_note(engine, user, note_id)


def _saved_note(conn, note: dict) -> dict:
    """bareNote after save: the columns alone."""
    return repo.find_stored(conn, "pharmacy_dispatch_notes", note["id"])


def cancel_dispatch_note(engine: Engine, request: Request, user, note_id: str,
                         reason: str) -> dict:
    if not reason.strip():
        raise bad_request("Say why the dispatch is being called back.")
    tenant = user.tenant_id
    alerts: list = []
    with engine.begin() as conn:
        note = _load(conn, tenant, "note", note_id, lock=True)
        _operator(conn, user, _source(note))
        if note["status"] != "In Transit":
            raise bad_request(f"This dispatch note is already {note['status'].lower()} and cannot"
                              " be called back.")
        source = stock.resolve_location(conn, tenant, *_source(note))
        before = _without_items(note)
        for item in note["items"]:
            stock.move(
                conn, user, alerts, medicine_id=_id(item["medicineId"]),
                batch_id=_id(item["batchId"]), location=source, delta=item["quantity"],
                kind="Stock In", reason="Dispatch called back", notes=reason.strip(),
                reference_id=note_id, reference_code=note["code"],
                source_pharmacy=_id(note["sourcePharmacyId"]),
                destination_pharmacy=_id(note["destinationPharmacyId"]))
        if note["requisitionId"]:
            requisition = _load(conn, tenant, "req", note["requisitionId"], lock=True)
            for item in note["items"]:
                line = next((r for r in requisition["items"]
                             if r["id"] == item["requisitionItemId"]), None)
                if line:
                    line["dispatchedQty"] = max(0, line["dispatchedQty"] - item["quantity"])
            if requisition["status"] != "Cancelled":
                _save_progress(conn, requisition)
        repo.update(conn, "pharmacy_dispatch_notes", note_id, status="Cancelled",
               cancelReason=reason.strip()[:500])
        _log(conn, request, user, "UPDATE", "pharmacy_dispatch_note", note_id, before,
             _saved_note(conn, note))
    _send_alerts(engine, tenant, alerts)
    _notify_dispatch(engine, user, note_id, "cancelled")
    return get_dispatch_note(engine, user, note_id)


def challan(engine: Engine, user, note_id: str) -> tuple[bytes, str]:
    with engine.connect() as conn:
        note = _load(conn, user.tenant_id, "note", note_id)
        _see_dispatch(conn, user, note)
        profile = repo.challan_profile(conn, user.tenant_id) or {}
    data = dispatch_response(note)
    name = next((v for v in (profile.get("tradeName"), profile.get("legalName")) if v is not None),
                "Pharmacy")
    licences = [v for v in (profile.get("drugLicense20"), profile.get("drugLicense21")) if v]
    sent = note["dispatchedAt"] or note["createdAt"]
    address = profile.get("addressLine")
    return render_dispatch_note({
        "code": note["code"], "kind": note["kind"], "status": note["status"],
        "dispatchedAt": sent, "clinicName": name, "clinicAddress": address,
        "drugLicenses": licences, "from": data["sourceName"], "to": data["destinationName"],
        "requisitionCode": data["requisitionCode"], "notes": note["notes"],
        "lines": [{"medicineName": i["medicineName"], "batchNo": i["batchNo"],
                   "expiryDate": str(i["expiryDate"]) if i["expiryDate"] else None,
                   "quantity": i["quantity"], "receivedQty": i["receivedQty"],
                   "unitCost": i["unitCost"]} for i in data["items"]],
        "totalQty": note["totalQty"], "totalValue": num(note["totalValue"])}), f"{note['code']}.pdf"


# --- Godowns and the dashboard ------------------------------------------------------------------

def batch_history(engine: Engine, user, warehouse_id: str, batch_id: str, query: dict) -> dict:
    tenant = user.tenant_id
    with engine.connect() as conn:
        warehouse = _warehouse(conn, tenant, warehouse_id)
        batch = repo.find_batch(conn, tenant, batch_id)
        if not batch:
            raise not_found("Batch not found")
        medicine = _by_id(conn, "pharmacy_medicines",
                          [batch["medicineId"]]).get(str(batch["medicineId"]))
        page = int(query.get("page") or 1)
        limit = int(query.get("limit") or 50)
        order = "ASC" if query.get("order") == "asc" else "DESC"
        base = {"tenant": tenant, "warehouse": warehouse_id, "batch": batch_id}
        totals = repo.move_totals(conn, base)
        first = repo.first_move(conn, base)
        held = repo.held_balance(conn, base)
        count, found = repo.move_page(conn, base, query, order, limit, page)

    def total(kind: str) -> int:
        return int(next((t["total"] for t in totals if t["kind"] == kind), 0))

    held_qty = int(num(held["stockQty"])) if held else 0
    opening = int(first["previousStock"]) if first else held_qty
    received, back, adjusted = total("received"), total("back"), total("adjusted")
    sent, written = 0 - total("sent"), 0 - total("writeoff")
    ledger = opening + received + back + adjusted - sent - written
    medicine_row = medicine or {}
    return {
        "warehouse": {"id": _id(warehouse["id"]), "name": warehouse["name"]},
        "batch": {
            "id": _id(batch["id"]), "batchNo": batch["batchNo"], "expiryDate": batch["expiryDate"],
            "mrp": None if batch["mrp"] is None else num(batch["mrp"]),
            "medicineId": _id(batch["medicineId"]),
            "medicineName": medicine_row.get("name") or _id(batch["medicineId"]),
            "medicineCode": medicine_row.get("code"), **_units(medicine)},
        "summary": {
            "opening": opening, "received": received, "cameBack": back, "adjusted": adjusted,
            "sentOut": sent, "writtenOff": written, "ledgerHeld": ledger, "held": held_qty,
            "matches": ledger == held_qty, "movements": sum(int(t["n"]) for t in totals),
            "firstAt": _local(first["firstAt"]) if first else None,
            "lastAt": _local(first["lastAt"]) if first else None},
        "rows": [{
            "id": _id(r["id"]), "code": r["code"],
            "transactionDate": _local(r["transactionDate"]), "type": r["type"], "kind": r["kind"],
            "delta": int(r["delta"]), "previousStock": int(r["previousStock"]),
            "newStock": int(r["newStock"]), "referenceType": r["referenceType"],
            "referenceCode": r["referenceCode"], "reason": r["reason"]} for r in found],
        "meta": {"page": page, "limit": limit, "totalItems": count,
                 "totalPages": max(1, math.ceil(count / limit))}}


def list_staff(engine: Engine, user, warehouse_id: str) -> list:
    tenant = user.tenant_id
    with engine.connect() as conn:
        _warehouse(conn, tenant, warehouse_id)
        ids = [str(r["userId"]) for r in repo.warehouse_staff_ordered(conn, tenant, warehouse_id)]
        if not ids:
            return []
        users = {str(r["id"]): r["email"] for r in repo.user_emails(conn, tenant, ids)}
        profiles = {str(r["userId"]): r for r in repo.user_names(conn, ids)}
    out = []
    for user_id in ids:
        profile = profiles.get(user_id) or {}
        name = " ".join(x for x in (profile.get("firstName"), profile.get("lastName")) if x)
        out.append({"userId": user_id, "name": name or users.get(user_id) or user_id,
                    "email": users.get(user_id)})
    return out


def set_staff(engine: Engine, request: Request, user, warehouse_id: str, user_ids: list) -> list:
    tenant = user.tenant_id
    unique = list(dict.fromkeys(user_ids))
    with engine.begin() as conn:
        _warehouse(conn, tenant, warehouse_id)
        if unique:
            found = repo.users_in_clinic(conn, tenant, unique)
            if len(found) != len(unique):
                raise bad_request("Every staff member must be a user of this clinic.")
        before = [str(r["userId"]) for r in repo.clear_warehouse_staff(conn, tenant, warehouse_id)
                  if r["deletedAt"] is None]
        for user_id in unique:
            repo.insert(conn, "pharmacy_warehouse_users", tenantId=tenant, warehouseId=warehouse_id,
                   userId=user_id)
        _log(conn, request, user, "UPDATE", "pharmacy_warehouse_staff", warehouse_id,
             {"userIds": before}, {"userIds": unique})
    return list_staff(engine, user, warehouse_id)


def list_sources(engine: Engine, user) -> list:
    tenant = user.tenant_id
    with engine.begin() as conn:
        mode = stock.supply_mode(conn, tenant)
        if mode == "off":
            return []
        visibility = _visibility(conn, user)
        staff = repo.all_warehouse_staff(conn, tenant)
        staffed = {str(r["warehouseId"]) for r in staff}
        posted = {str(r["warehouseId"]) for r in staff if str(r["userId"]) == str(user.id)}
        if mode == "godown":
            found = repo.list_godowns(conn, tenant)
            return [{"type": "warehouse", "id": str(w["id"]), "name": w["name"],
                     "branchId": _id(w["branchId"])} for w in found
                    if visibility["all"] or str(w["id"]) in posted
                    or (str(w["id"]) not in staffed
                        and (not w["branchId"] or str(w["branchId"]) in visibility["branches"]))]
        found = repo.list_hubs(conn, tenant)
        return [{"type": "pharmacy", "id": str(h["id"]), "name": h["name"],
                 "branchId": _id(h["branchId"])} for h in found
                if visibility["all"] or str(h["branchId"]) in visibility["branches"]]


def dashboard(engine: Engine, user, query: dict) -> dict:
    tenant = user.tenant_id
    with engine.begin() as conn:
        _enabled(conn, tenant)
    warehouse, hub = query.get("warehouseId"), query.get("pharmacyId")
    if bool(warehouse) == bool(hub):
        raise bad_request("Choose one godown or one hub pharmacy.")
    kind, place = ("warehouse", warehouse) if warehouse else ("pharmacy", hub)
    column = "warehouseId" if warehouse else "pharmacyId"
    with engine.connect() as conn:
        _operator(conn, user, (kind, place))
        location = (_warehouse if warehouse else _pharmacy)(conn, tenant, place)
        balances = repo.dashboard_balances(conn, tenant, column, place, kind)
        today = date.fromisoformat(utc_today())
        items, quantity, worth, expiring = set(), 0, 0.0, []
        for balance in balances:
            held = int(num(balance["qty"]))
            items.add(str(balance["medicineId"]))
            quantity += held
            worth += held * num(balance["purchasePrice"])
            if balance["expiryDate"]:
                days = (balance["expiryDate"] - today).days
                if days <= NEAR_EXPIRY_DAYS:
                    expiring.append({
                        "medicineId": str(balance["medicineId"]), "medicineName": balance["name"],
                        "batchId": str(balance["batchId"]), "batchNo": balance["batchNo"],
                        "expiryDate": balance["expiryDate"], "daysToExpiry": days, "qty": held,
                        **_units(balance)})
        expiring.sort(key=lambda e: e["daysToExpiry"])
        source_column = "sourceWarehouseId" if warehouse else "sourcePharmacyId"
        requisitions = _complete(conn, "req", repo.open_requisitions(
            conn, tenant, source_column, place))
        ends = (("sourceWarehouseId", "destinationWarehouseId") if warehouse
                else ("sourcePharmacyId", "destinationPharmacyId"))
        transit = _complete(conn, "note", repo.notes_in_transit(conn, tenant, ends, place))
        parent_column = "warehouseId" if warehouse else "parentPharmacyId"
        fed = [{"pharmacyId": str(p["id"]), "pharmacyName": p["name"],
                "belowReorderCount": len(_reorder_at(conn, tenant, ("pharmacy", str(p["id"]))))}
               for p in repo.fed_pharmacies(conn, tenant, parent_column, place)]
        buy = _reorder_at(conn, tenant, (kind, place))
        return {
            "location": {"type": kind, "id": str(location["id"]), "name": location["name"],
                         "branchId": _id(location["branchId"])},
            "itemCount": len(items), "totalQty": quantity,
            "totalValue": js_round(worth * 100) / 100,
            "openRequisitionCount": len(requisitions),
            "openRequisitions": [requisition_response(r) for r in requisitions],
            "inTransitCount": len(transit),
            "inTransit": [dispatch_response(n) for n in transit],
            "nearExpiry": expiring[:50], "fedPharmacies": fed,
            "purchaseSuggestions": [{
                "medicineId": s["medicineId"], "medicineName": s["medicine"]["name"],
                "onHand": s["onHand"], "reorderLevel": s["reorderLevel"],
                "suggestedQty": s["suggestedQty"], **_units(s["medicine"])} for s in buy]}

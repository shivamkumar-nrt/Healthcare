"""Port of procedure-resource-reservation.service.ts. Every function runs inside the
caller's transaction. `case` is the sitting as it stands in memory."""

from datetime import datetime, timedelta

from sqlalchemy.engine import Connection

from app.common.filters.errors import ApiError, bad_request
from app.core.service_catalogue import plain_number
from app.modules.procedure_inventory.repository.procedure_inventory_common_repository import insert
from app.modules.procedure_workflow.repository import procedure_workflow_reservations_repository as repo
from app.modules.procedure_workflow.entity.procedure_workflow_entity import ACTIVE, STAMP, TERMINAL


def _release(conn: Connection, tenant_id: str, case_id, reason: str, status: str) -> None:
    repo.release(conn, tenant_id, case_id, reason, status)


def _window(case: dict, minutes) -> tuple[datetime, datetime]:
    duration = max(1, float(minutes or 0) or 60)
    match = STAMP.match(f"{case['scheduledDate']}T{case['scheduledTime']}")
    if not match:  # An Invalid Date reaches the database and fails there.
        raise ApiError(500, "Internal server error")
    start = datetime.fromisoformat(match[1]) + (
        timedelta(days=1) if match[2] == "24:00"
        else timedelta(hours=int(match[2][:2]), minutes=int(match[2][3:])))
    return start, start + timedelta(minutes=duration)


def _insert(conn: Connection, case: dict, kind: str, label, **values) -> None:
    insert(conn, "procedure_resource_reservations", {
        "tenantId": case["tenantId"], "scheduledCaseId": case["id"], "resourceType": kind,
        "resourceLabel": label, "quantity": 1, "status": "Active", **values})


def _conflict(conn: Connection, case: dict, kind: str, column: str, value, start, end) -> bool:
    return repo.has_conflict(conn, case, kind, column, value, start, end)


def reserve(conn: Connection, case: dict, duration_minutes) -> None:
    """reserveForScheduledCase: replaces the case's room, equipment and stock holds."""
    _release(conn, case["tenantId"], case["id"],
             "Replaced by latest scheduled procedure resource plan", "Released")
    if case["status"] not in ACTIVE:
        return
    if case["roomId"]:
        start, end = _window(case, duration_minutes)
        if _conflict(conn, case, "Room", "roomId", case["roomId"], start, end):
            raise bad_request("Selected procedure room is already reserved for this time window.")
        _insert(conn, case, "Room", case["roomLabel"], roomId=case["roomId"], startAt=start,
                endAt=end)

    equipment_ids = list(dict.fromkeys(
        line.get("equipmentId") for line in case["plannedEquipment"]
        if isinstance(line.get("equipmentId"), str) and line.get("equipmentId")))
    if equipment_ids:
        rows = repo.equipment_by_ids(conn, case["tenantId"], equipment_ids)
        for equipment_id in equipment_ids:
            equipment = rows.get(equipment_id.lower())
            if not equipment:
                raise bad_request("Selected equipment was not found.")
            name = equipment["name"]
            if not equipment["isActive"] or equipment["status"] == "Retired":
                raise bad_request(f"{name} is not available for scheduling.")
            if equipment["status"] == "Under Maintenance":
                raise bad_request(f"{name} is under maintenance and cannot be scheduled.")
            start, end = _window(case, duration_minutes)
            if _conflict(conn, case, "Equipment", "equipmentId", equipment["id"], start, end):
                raise bad_request(f"{name} is already reserved for this time window.")
            _insert(conn, case, "Equipment", name, equipmentId=str(equipment["id"]),
                    startAt=start, endAt=end)

    _reserve_consumables(conn, case)


def active_reserved_quantities(conn: Connection, tenant_id: str, ids: list | None = None) -> dict:
    if ids is not None and not ids:
        return {}
    rows = repo.active_reserved(conn, tenant_id, ids)
    return {str(row[0]): float(row[1]) for row in rows}


def _reserve_consumables(conn: Connection, case: dict) -> None:
    wanted: dict = {}
    for line in case["plannedConsumables"]:
        key, quantity = line.get("consumableId"), float(line.get("quantity") or 0)
        if key and quantity > 0:
            wanted[key] = {**line, "quantity": quantity + wanted.get(key, {}).get("quantity", 0)}
    if not wanted:
        return
    rows = repo.consumables_by_ids(conn, case["tenantId"], list(wanted))
    reserved = active_reserved_quantities(conn, case["tenantId"], list(wanted))
    for key, line in wanted.items():
        consumable = rows.get(key.lower())
        if not consumable or not consumable["isActive"]:
            raise bad_request(f'Consumable "{line["name"]}" is no longer available.')
        status = consumable["status"]
        if status in ("Expired", "Out of Stock"):
            raise bad_request(f'Consumable "{consumable["name"]}" is {status.lower()} and cannot'
                              " be reserved.")
        available = max(0, float(consumable["stockQty"]) - reserved.get(str(consumable["id"]), 0))
        if line["quantity"] > available:
            raise bad_request(
                f"Only {plain_number(available)} {consumable['unit']} available for"
                f" {consumable['name']}; requested {plain_number(line['quantity'])}.")
        _insert(conn, case, "Consumable", consumable["name"], consumableId=key,
                quantity=line["quantity"], consumableUsageType=consumable["usageType"])


def release_for_status(conn: Connection, case: dict) -> None:
    if case["status"] not in TERMINAL:
        return
    reason, status = {
        "Cancelled": ("Scheduled procedure cancelled", "Cancelled"),
        "Not Available": ("Patient not available for scheduled procedure", "Cancelled"),
        "Checked Out": ("Scheduled procedure checked out", "Released"),
    }[case["status"]]
    _release(conn, case["tenantId"], case["id"], reason, status)


def release_consumables(conn: Connection, case: dict, consumed: set) -> None:
    repo.release_consumables(conn, case, [c.lower() for c in consumed])

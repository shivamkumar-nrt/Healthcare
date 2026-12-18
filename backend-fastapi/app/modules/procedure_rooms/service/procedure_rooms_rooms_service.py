"""Procedure rooms themselves. Port of procedure-rooms.service.ts and its mapper."""

import re
from datetime import UTC, datetime

from sqlalchemy.engine import Connection, Engine

from app.common.guards.auth import User, is_uuid
from app.core.branches import assert_branch_allowed, branch_filter_ids
from app.common.filters.errors import bad_request, not_found
from app.common.interceptors.response import iso_utc
from app.modules.procedure_inventory.repository.procedure_inventory_common_repository import insert
from app.modules.procedure_rooms.repository import procedure_rooms_rooms_repository as repo
from app.modules.procedure_rooms.service import procedure_rooms_infrastructure_service as infrastructure
from app.modules.procedure_rooms.service import procedure_rooms_masters_service as masters
from app.modules.procedure_rooms.service import procedure_rooms_slots_service as slots
from app.modules.procedure_rooms.entity.procedure_rooms_rooms_entity import JSON_COLUMNS, SCOPED, TYPE
from app.modules.procedure_rooms.service.procedure_rooms_common_service import log

def _str(value):
    return str(value) if value else None


def _list_item(row, bookings: int) -> dict:
    equipment = row["equipment"]
    return {
        "id": str(row["id"]),
        "branchId": _str(row["branchId"]),
        "branchName": row.get("branchName"),
        "name": row["name"],
        "code": row["code"],
        "type": row["type"],
        "floor": row["floor"],
        "building": row["building"],
        "floorId": str(row["floorId"]),
        "buildingId": _str(row.get("buildingId")),
        "wardId": _str(row["wardId"]),
        "wardName": row.get("wardName"),
        "capacity": row["capacity"],
        "status": row["status"],
        "equipmentCount": len(equipment),
        "equipmentIssueCount": sum(e.get("status") != "Working" for e in equipment),
        "todayBookingsCount": bookings,
        "isActive": row["isActive"],
        "createdAt": iso_utc(row["createdAt"]),
        "updatedAt": iso_utc(row["updatedAt"]),
    }


def _detail(row, day: str, bookings: list) -> dict:
    cleaned = row["lastCleanedAt"]
    maintenance = row["nextMaintenanceDate"]
    return {
        **_list_item(row, len(bookings)),
        "equipment": [
            {"id": e.get("id"), "name": e.get("name"), "status": e.get("status"),
             "lastMaintenance": e.get("lastMaintenance")}
            for e in row["equipment"]
        ],
        "features": list(row["features"]),
        "operatingHours": {"start": row["operatingHours"].get("start"),
                           "end": row["operatingHours"].get("end")},
        "turnaroundTime": row["turnaroundTime"],
        "notes": row["notes"],
        # Application-set, so stored as server-local wall-clock.
        "lastCleanedAt": iso_utc(cleaned.astimezone(UTC)) if cleaned else None,
        "nextMaintenanceDate": maintenance.isoformat() if maintenance else None,
        "bookings": bookings,
        "bookingDate": day,
    }


def _find(conn: Connection, user: User, room_id: str) -> dict:
    row = repo.find(conn, user.tenant_id, room_id)
    if not row:
        raise not_found("Procedure room not found")
    if row["branchId"]:
        assert_branch_allowed(conn, user, str(row["branchId"]))
    return dict(row)


def _bookings(conn, user: User, room: dict, day: str) -> list:
    return slots.bookings_by_room(conn, user.tenant_id, [room], day)[str(room["id"])]


def _scope(conn, request, user, branch_id, where: list, params: dict) -> None:
    ids = branch_filter_ids(conn, user, request.headers.get("x-active-branch-id"), branch_id)
    if ids is None:
        return
    if not ids:
        where.append("1 = 0")
        return
    where.append('r."branchId" = ANY(CAST(:branches AS uuid[]))')
    params["branches"] = ids


def _calendar_colors(conn, tenant_id: str) -> dict:
    """The room colours set in Settings > Appearance; display only."""
    stored = repo.calendar_colors(conn, tenant_id)
    rooms = stored.get("room") if isinstance(stored, dict) else None
    return {
        key.lower(): value.strip().lower()
        for key, value in (rooms.items() if isinstance(rooms, dict) else [])
        if is_uuid(key) and isinstance(value, str)
        and re.fullmatch(r"#[0-9a-fA-F]{6}", value.strip())
    }


def list_rooms(engine: Engine, request, user: User, query: dict, branch_id):
    where, params = [SCOPED], {"tenant": user.tenant_id}
    with engine.connect() as conn:
        _scope(conn, request, user, branch_id, where, params)
        rows, meta, links = repo.paginate_rooms(conn, query, where, params)
        booked = slots.bookings_by_room(conn, user.tenant_id, rows, slots.today_utc())
        colors = _calendar_colors(conn, user.tenant_id)
    data = [{**_list_item(r, len(booked[str(r["id"])])),
             "calendarColor": colors.get(str(r["id"]))} for r in rows]
    return data, meta, links


def summary(engine, tenant_id: str) -> dict:
    with engine.connect() as conn:
        rooms = repo.status_rows(conn, tenant_id)
        today = repo.count_today_cases(conn, tenant_id, slots.today_utc())
    return {
        "totalRooms": len(rooms),
        "activeRooms": sum(r["isActive"] for r in rooms),
        "availableRooms": sum(r["status"] == "Available" for r in rooms),
        "maintenanceRooms": sum(r["status"] == "Maintenance" for r in rooms),
        "todayBookings": today,
    }


def get_room(engine, user, room_id: str, day: str | None) -> dict:
    day = slots.today_utc() if day is None else day
    with engine.connect() as conn:
        room = _find(conn, user, room_id)
        return _detail(room, day, _bookings(conn, user, room, day))


def schedule(engine, request, user, query: dict) -> dict:
    day = query.get("date")
    day = slots.today_utc() if day is None else day
    where = [SCOPED, 'r."isActive" = true']
    params = {"tenant": user.tenant_id}
    for key, column in (("type", "r.type"), ("roomId", "r.id")):
        if query.get(key):
            where.append(f"{column} = :{key}")
            params[key] = query[key]
    with engine.connect() as conn:
        _scope(conn, request, user, query.get("branchId"), where, params)
        rooms = repo.schedule_rooms(conn, where, params)
        booked = slots.bookings_by_room(conn, user.tenant_id, rooms, day)
    items = [{
        "id": str(r["id"]), "name": r["name"], "code": r["code"], "type": r["type"],
        "status": r["status"], "floor": r["floor"], "building": r["building"],
        "wardName": r["wardName"],
        "operatingHours": {"start": r["operatingHours"].get("start"),
                           "end": r["operatingHours"].get("end")},
        "bookings": booked[str(r["id"])],
    } for r in rooms]
    return {"date": day, "totalBookings": sum(len(i["bookings"]) for i in items), "rooms": items}


def availability(engine, user, query: dict) -> dict:
    with engine.connect() as conn:
        room = _find(conn, user, query["roomId"])
        return slots.room_availability(conn, user.tenant_id, room, query)


def staff_availability(engine, tenant_id: str, query: dict) -> dict:
    with engine.connect() as conn:
        return slots.staff_availability(conn, tenant_id, query)


# ── Writes ──────────────────────────────────────────────────────────────────

def _js_date(value: str | None) -> datetime | None:
    """`new Date(value)`, as the server-local wall-clock node-postgres stores."""
    if not value:
        return None
    parsed = datetime.fromisoformat(value.replace("z", "Z"))
    if len(value) <= 10:  # a date alone is UTC midnight
        parsed = parsed.replace(tzinfo=UTC)
    return parsed.astimezone().replace(tzinfo=None)


def _normalize(body: dict, location: dict) -> dict:
    hours = body.get("operatingHours")
    opening = {"start": hours["start"].strip(), "end": hours["end"].strip()}
    if opening["start"] >= opening["end"]:
        raise bad_request("Room operating hours end time must be later than start time.")
    active = body.get("isActive")
    equipment = [
        {"id": e["id"].strip(), "name": e["name"].strip(), "status": e["status"],
         "lastMaintenance": e.get("lastMaintenance")}
        for e in body["equipment"]
    ]
    return {
        "name": body["name"].strip(),
        "code": body["code"].strip().upper(),
        "type": body["type"],
        "floorId": location["floorId"],
        "wardId": location["wardId"],
        "floor": location["floorName"],
        "building": location["buildingName"],
        "capacity": int(body["capacity"]),
        "status": body["status"],
        "features": [f.strip() for f in body["features"] if f.strip()],
        "operatingHours": opening,
        "turnaroundTime": int(body["turnaroundTime"]),
        "isActive": True if active is None else active,
        "notes": (body.get("notes") or "").strip() or None,
        "lastCleanedAt": _js_date(body.get("lastCleanedAt")),
        "nextMaintenanceDate": body.get("nextMaintenanceDate"),
        "equipment": [e for e in equipment if e["id"] and e["name"]],
    }


def _save(conn, room: dict, values: dict) -> None:
    """TypeORM save: only changed columns are written."""
    def differs(key, value):
        stored = room[key]
        if key in JSON_COLUMNS or isinstance(value, (bool, int)) or value is None or stored is None:
            return stored != value
        return str(stored) != str(value)

    changed = {k: v for k, v in values.items() if differs(k, v)}
    if changed:
        repo.update_columns(conn, room["id"], changed)


def _check_masters(values: dict, allowed: dict, only: tuple | None = None) -> None:
    checks = []
    if values.get("type"):
        checks.append(("room_type", values["type"], "Room type"))
    if values.get("status"):
        checks.append(("room_status", values["status"], "Room status"))
    checks += [("room_feature", f, "Room feature") for f in values["features"]]
    checks += [("equipment_status", e["status"], "Equipment status") for e in values["equipment"]]
    for category, value, label in checks:
        if only and category not in only:
            continue
        if value.strip().lower() not in allowed[category]:
            raise bad_request(f'{label} "{value}" is not an active tenant master option.')


def _check_equipment(conn, equipment: list, tenant_id: str) -> None:
    ids = list(dict.fromkeys(e["id"] for e in equipment))
    if not ids:
        return
    count = repo.count_active_equipment(conn, tenant_id, ids)
    if count != len(ids):
        raise bad_request("Selected equipment is not available for this tenant.")


def _check_unique(conn, tenant_id: str, values: dict, exclude=None) -> None:
    for column, value, message in (
        ("UPPER(code)", values["code"].upper(), "Procedure room code already exists."),
        ("LOWER(name)", values["name"].lower(), "Procedure room name already exists."),
    ):
        if repo.exists_value(conn, tenant_id, column, value, exclude):
            raise bad_request(message)


def create_room(engine, request, user, body: dict) -> dict:
    location = infrastructure.resolve_room_location(
        engine, user, body["floorId"], body.get("wardId"))
    with engine.begin() as conn:
        values = _normalize(body, location)
        _check_masters(values, masters.active_name_sets(engine, user.tenant_id))
        _check_equipment(conn, values["equipment"], user.tenant_id)
        _check_unique(conn, user.tenant_id, values)
        room_id = insert(conn, "procedure_rooms", repo.bind(
            {"tenantId": user.tenant_id, **values, "branchId": location["branchId"]}))
        detail = _detail(_find(conn, user, room_id), slots.today_utc(), [])
        log(conn, request, user, "CREATE", TYPE, room_id, None, detail)
    return detail


def update_room(engine, request, user, room_id: str, body: dict) -> dict:
    with engine.begin() as conn:
        room = _find(conn, user, room_id)
        floor_id = body["floorId"]
        ward_id = body.get("wardId")
        if floor_id == str(room["floorId"]) and ward_id is None:
            ward_id = _str(room["wardId"])
        location = infrastructure.resolve_room_location(engine, user, floor_id, ward_id)
        day = slots.today_utc()
        old = _detail(room, day, _bookings(conn, user, room, day))
        values = _normalize(body, location)
        _check_masters(values, masters.allowed_name_sets_for_room(engine, user.tenant_id, room))
        _check_equipment(conn, values["equipment"], user.tenant_id)
        _check_unique(conn, user.tenant_id, values, room_id)
        # NestJS bug kept: TypeORM saves a loaded relation over its changed id, so the
        # floor never changes and a room that has a ward keeps it.
        if room["buildingId"] is not None:
            values.pop("floorId")
        if room["wardName"] is not None:
            values.pop("wardId")
        if location["branchId"] != _str(room["branchId"]):
            values["branchId"] = location["branchId"]
        _save(conn, room, values)
        if room["name"] != values["name"]:
            repo.relabel_cases(conn, user.tenant_id, room["id"], values["name"], room["name"])
        saved = _find(conn, user, room_id)
        detail = _detail(saved, day, _bookings(conn, user, saved, day))
        log(conn, request, user, "UPDATE", TYPE, room_id, old, detail)
    return detail


def update_status(engine, request, user, room_id: str, status: str) -> dict:
    with engine.begin() as conn:
        room = _find(conn, user, room_id)
        _check_masters({"status": status, "features": [], "equipment": []},
                       masters.allowed_name_sets_for_room(engine, user.tenant_id, room),
                       ("room_status",))
        old = _detail(room, slots.today_utc(), [])
        _save(conn, room, {"status": status})
        detail = _detail(_find(conn, user, room_id), slots.today_utc(), [])
        log(conn, request, user, "STATUS_CHANGE", TYPE, room_id, old, detail)
    return detail


def delete_room(engine, request, user, room_id: str) -> dict:
    with engine.begin() as conn:
        room = _find(conn, user, room_id)
        params = {"tenant": user.tenant_id, "id": room["id"], "name": room["name"],
                  "today": slots.today_utc()}
        if repo.has_upcoming_cases(conn, params):
            raise bad_request("This room is linked to upcoming scheduled procedures and cannot"
                              " be deleted.")
        in_use = repo.beds_in_use(conn, params)
        if in_use:
            raise bad_request(
                f"This room still has beds in use ({', '.join(in_use)}). Discharge or transfer"
                " the patients in them before deleting the room.")
        old = _detail(room, slots.today_utc(), [])
        repo.soft_delete(conn, params)
        log(conn, request, user, "DELETE", TYPE, room_id, old, None)
    return old

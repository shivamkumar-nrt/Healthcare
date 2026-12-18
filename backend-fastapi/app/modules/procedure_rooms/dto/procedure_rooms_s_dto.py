"""The procedure-rooms DTOs. A DTO's own fields come before inherited ones."""

import math
import re

from app.core import dto
from app.core.iso8601 import date_string

CATEGORIES = ("room_type", "room_feature", "room_status", "equipment_status",
              "bed_category", "bed_feature")
BED_STATUSES = ("Vacant", "Occupied", "Reserved", "Under Cleaning", "Out of Service")
STAFF_ROLES = ("therapist", "consultant")
_TIME = re.compile(r"([01]\d|2[0-3]):[0-5]\d\Z")
F = dto.Field
_NULL = object()


def js_number(value):
    """class-transformer's @Type(() => Number)."""
    if value is None or isinstance(value, bool):
        return value if value is None else int(value)
    if isinstance(value, list):
        return [js_number(v) for v in value]
    if isinstance(value, (int, float)):
        return value
    if isinstance(value, str):
        text = value.strip()
        if not text:
            return 0
        try:
            number = float(text)
        except ValueError:
            return math.nan
        return int(number) if number.is_integer() else number
    return math.nan


def with_numbers(body, *keys: str) -> dict:
    body = dict(body) if isinstance(body, dict) else {}
    for key in keys:
        if key in body:
            body[key] = js_number(body[key])
    return body


def _text(key, maximum, minimum=0, optional=False):
    return F(*dto.string(key, maximum, minimum), optional=optional)


def _uuid(key, optional=False):
    return F(*dto.uuid_value(key), optional=optional)


def _flag(key):
    return F(*dto.boolean(key), optional=True)


def _integer(key, low, high=None, optional=False):
    return F(*dto.integer(key, low, high), optional=optional)


def _date(key, optional=False):
    return F(*date_string(key), optional=optional)


def _matches_time(key):
    return (
        (lambda v: isinstance(v, str) and bool(_TIME.match(v)),
         f"{key} must match /^([01]\\d|2[0-3]):[0-5]\\d$/ regular expression"),
        (lambda v: isinstance(v, str), f"{key} must be a string"),
    )


EQUIPMENT_LINE = {
    "id": _text("id", 80, 1),
    "name": _text("name", 255, 1),
    "status": _text("status", 120, 1),
    "lastMaintenance": _date("lastMaintenance", optional=True),
}
HOURS = {"start": F(*_matches_time("start")), "end": F(*_matches_time("end"))}


def _nested_one(key):
    return ((lambda v: v is None or isinstance(v, (dict, list)),
             f"nested property {key} must be either object or array"),)


ROOM = {
    "name": _text("name", 160, 2),
    "code": _text("code", 40, 2),
    "type": _text("type", 120, 1),
    "floorId": _uuid("floorId"),
    "wardId": _uuid("wardId", optional=True),
    "capacity": _integer("capacity", 1),
    "status": _text("status", 120, 1),
    "features": F(*dto.string_list("features", 100, 120)),
    # ValidateNested alone: a missing object passes, as in class-validator.
    "operatingHours": F(*_nested_one("operatingHours"), items=HOURS, optional=True),
    "turnaroundTime": _integer("turnaroundTime", 0),
    "isActive": _flag("isActive"),
    "notes": _text("notes", 3000, optional=True),
    "lastCleanedAt": _date("lastCleanedAt", optional=True),
    "nextMaintenanceDate": _date("nextMaintenanceDate", optional=True),
    "equipment": F(*dto.object_list("equipment", 200), items=EQUIPMENT_LINE),
}
ROOM_STATUS = {"status": _text("status", 120, 1)}


def room(body) -> dict:
    body = with_numbers(body, "capacity", "turnaroundTime")
    # ValidateNested refuses an explicit null but passes an absent value.
    checked = {k: _NULL if v is None and k in ("operatingHours", "equipment") else v
               for k, v in body.items()}
    dto.check(checked, ROOM)
    return body


BUILDING = {
    "branchId": _uuid("branchId"),
    "name": _text("name", 160, 2),
    "code": _text("code", 20, optional=True),
    "isActive": _flag("isActive"),
}
FLOOR = {
    "buildingId": _uuid("buildingId"),
    "name": _text("name", 100, 1),
    "floorNumber": _integer("floorNumber", 0, 500),
    "isActive": _flag("isActive"),
}
WARD = {
    "floorId": _uuid("floorId"),
    "name": _text("name", 160, 2),
    "code": _text("code", 20, optional=True),
    "wardType": _text("wardType", 40, optional=True),
    "ratePerDay": F(*dto.number("ratePerDay", 0, 9999999, 2), optional=True),
    "isActive": _flag("isActive"),
}


def _features(key, maximum):
    def each(value):
        return all(isinstance(v, str) for v in (value if isinstance(value, list) else [value]))

    return (
        (each, f"each value in {key} must be a string"),
        (lambda v: isinstance(v, list) and len(v) <= maximum,
         f"{key} must contain no more than {maximum} elements"),
        (lambda v: isinstance(v, list), f"{key} must be an array"),
    )


BED = {
    "bedNumber": _text("bedNumber", 20, 1),
    "category": _text("category", 40, 1),
    "features": F(*_features("features", 30), optional=True),
    "isActive": _flag("isActive"),
}
BED_UPDATE = {"status": F(*dto.one_of("status", BED_STATUSES), optional=True), **BED}

MASTER_OPTION = {
    "name": _text("name", 120, 1),
    "description": _text("description", 1000, optional=True),
    "isActive": _flag("isActive"),
    "sortOrder": _integer("sortOrder", 0, optional=True),
}

BED_BOARD = {
    "buildingId": _uuid("buildingId"),
    "floorId": _uuid("floorId", optional=True),
    "wardId": _uuid("wardId", optional=True),
    "roomId": _uuid("roomId", optional=True),
    "category": F((lambda v: isinstance(v, str), "category must be a string"), optional=True),
    "status": F((lambda v: isinstance(v, str), "status must be a string"), optional=True),
}
DETAIL_QUERY = {"date": _date("date", optional=True)}
SCHEDULE_QUERY = {
    "type": _text("type", 120, 1, optional=True),
    "roomId": _uuid("roomId", optional=True),
    "branchId": _uuid("branchId", optional=True),
    **DETAIL_QUERY,
}
AVAILABILITY_QUERY = {
    "roomId": _uuid("roomId"),
    "date": _date("date"),
    "durationMinutes": _integer("durationMinutes", 5),
    "branchId": _uuid("branchId", optional=True),
    "slotIntervalMinutes": _integer("slotIntervalMinutes", 5, optional=True),
    "therapistId": _uuid("therapistId", optional=True),
    "excludeScheduledCaseId": _uuid("excludeScheduledCaseId", optional=True),
    "excludeAppointmentId": _uuid("excludeAppointmentId", optional=True),
}
STAFF_QUERY = {
    "staffId": _uuid("staffId"),
    "role": F(*dto.one_of("role", STAFF_ROLES)),
    "therapistId": _uuid("therapistId", optional=True),
    "branchId": _uuid("branchId"),
    "date": _date("date"),
    "durationMinutes": _integer("durationMinutes", 5),
    "slotIntervalMinutes": _integer("slotIntervalMinutes", 5, optional=True),
    "excludeScheduledCaseId": _uuid("excludeScheduledCaseId", optional=True),
    "excludeAppointmentId": _uuid("excludeAppointmentId", optional=True),
}

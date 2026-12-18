"""Request validation schemas for schedules and leave."""

import re

from app.core import dto
from app.core.nest_rules import uuid_value
from app.modules.schedules.entity.schedules_entity import DAYS, LEAVE_STATUSES, LEAVE_TYPES, SESSION_TYPES

_TIME = r"([01][0-9]|2[0-3]):([0-5][0-9])"


def _time(key: str) -> tuple:
    return (
        (lambda v: isinstance(v, str) and bool(re.fullmatch(_TIME, v)),
         f"{key} must be in HH:mm format."),
        (lambda v: isinstance(v, str), f"{key} must be a string"),
    )


def _date(key: str) -> tuple:
    return (
        (lambda v: isinstance(v, str) and bool(re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", v)),
         f"{key} must match /^\\d{{4}}-\\d{{2}}-\\d{{2}}$/ regular expression"),
        (lambda v: isinstance(v, str), f"{key} must be a string"),
    )


def _text(key: str) -> tuple:
    return ((lambda v: isinstance(v, str), f"{key} must be a string"),)


SESSION = {
    "day": dto.Field(*dto.enum_of("day", DAYS)),
    "startTime": dto.Field(*_time("startTime")),
    "endTime": dto.Field(*_time("endTime")),
    "type": dto.Field(*dto.enum_of("type", SESSION_TYPES)),
    "slotDuration": dto.Field(*dto.integer("slotDuration", 5, 180)),
    "maxPatientsPerSlot": dto.Field(*dto.integer("maxPatientsPerSlot", 1, 50)),
    "status": dto.Field(*dto.enum_of("status", ("active", "inactive"))),
}
SCHEDULE = {
    "doctorId": dto.Field(*uuid_value("doctorId")),
    "departmentId": dto.Field(*uuid_value("departmentId")),
    "branchId": dto.Field(*uuid_value("branchId")),
    "sessions": dto.Field(
        (lambda v: isinstance(v, list) and len(v) >= 1, "sessions must contain at least 1 elements"),
        (lambda v: isinstance(v, list), "sessions must be an array"),
        (lambda v: v is None or isinstance(v, (list, dict)),
         "each value in nested property sessions must be either object or array"),
        items=SESSION,
    ),
}
LEAVE = {
    "doctorId": dto.Field(*uuid_value("doctorId")),
    "startDate": dto.Field(*_date("startDate")),
    "endDate": dto.Field(*_date("endDate")),
    "leaveType": dto.Field(*dto.enum_of("leaveType", LEAVE_TYPES)),
    "reason": dto.Field(*_text("reason")),
    "coveringDoctorId": dto.Field(*uuid_value("coveringDoctorId"), optional=True),
    "notifyPatients": dto.Field(*dto.boolean("notifyPatients"), optional=True),
    "notes": dto.Field(*_text("notes"), optional=True),
}
# A subclass's own fields are reported before the inherited ones.
LEAVE_UPDATE = {
    "status": dto.Field(*dto.enum_of("status", LEAVE_STATUSES), optional=True),
    **LEAVE,
}
LEAVE_QUERY = {
    "doctorId": dto.Field(*uuid_value("doctorId"), optional=True),
    "status": dto.Field(*dto.enum_of("status", LEAVE_STATUSES), optional=True),
}

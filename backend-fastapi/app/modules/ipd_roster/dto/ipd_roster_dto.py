"""Request validation schema for the nurse roster."""

import re

from app.core.dto import Field, one_of, string, uuid_value
from app.modules.ipd_roster.entity.ipd_roster_entity import DUTY_ROLES, SHIFTS


def is_day(value) -> bool:
    return isinstance(value, str) and bool(re.fullmatch(r"\d{4}-\d\d-\d\d", value, re.ASCII))


ASSIGN_FIELDS = {
    "wardId": Field(*uuid_value("wardId")),
    "nurseUserId": Field(*uuid_value("nurseUserId")),
    "shiftDate": Field((is_day, "Use a date as YYYY-MM-DD")),
    "shift": Field(*one_of("shift", SHIFTS)),
    "dutyRole": Field(*one_of("dutyRole", DUTY_ROLES), optional=True),
    "note": Field(*string("note", 300), optional=True),
}

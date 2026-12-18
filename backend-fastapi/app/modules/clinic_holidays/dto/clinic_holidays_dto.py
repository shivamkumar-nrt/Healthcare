"""Request validation schemas for clinic holidays."""

import re

from app.common.guards.auth import is_uuid
from app.common.pipes.validation import Boolean, Rule, String
from app.modules.clinic_holidays.entity.clinic_holidays_entity import HOLIDAY_TYPES


def _iso_date(name: str) -> Rule:
    return Rule(
        lambda v: bool(re.fullmatch(r"\d{4}-\d{2}-\d{2}", v)),
        f"{name} must be in YYYY-MM-DD format.", required=True, is_text=True,
    )


BRANCH_MESSAGE = "Branch is not a valid selection."
FIELDS = {
    "name": String(160, min_length=2, required=True),
    "startDate": _iso_date("startDate"),
    "endDate": _iso_date("endDate"),
    "holidayType": Rule(
        lambda v: v in HOLIDAY_TYPES,
        f"Holiday type must be one of: {', '.join(HOLIDAY_TYPES)}.", required=True,
    ),
    "branchId": Rule(is_uuid, BRANCH_MESSAGE),
    "description": String(1000),
    "repeatsAnnually": Boolean(),
    "isActive": Boolean(),
}
IMPACT_FIELDS = {
    "startDate": _iso_date("startDate"),
    "endDate": _iso_date("endDate"),
    "branchId": Rule(lambda v: v == "" or is_uuid(v), BRANCH_MESSAGE),
    "repeatsAnnually": Rule(lambda v: True, ""),  # any text becomes true or false
}

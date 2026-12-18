"""Request validation schemas for donation rules."""

import re

from app.core import dto as rules
from app.core.blood_bank import http
from app.core.blood_bank.constants import INTERVAL_UNITS
from app.core.dto import Field
from app.core.jsnum import to_number

_DATE_ONLY = re.compile(r"\A\d{4}-\d{2}-\d{2}\Z", re.ASCII)


def _date(key: str, optional: bool = False) -> Field:
    return Field(*http.matches(key, _DATE_ONLY, f"{key} must be YYYY-MM-DD"),
                 (lambda v: isinstance(v, str), f"{key} must be a string"), optional=optional)


FIELDS = {
    "name": http.required_text("name", 160),
    "bloodBankId": http.uuid_field("bloodBankId", optional=True),
    "donationType": http.optional_text("donationType", 60),
    "intervalValue": http.int_field("intervalValue", 1, 100000, optional=False),
    "intervalUnit": http.one_of_field("intervalUnit", INTERVAL_UNITS),
    "effectiveFrom": _date("effectiveFrom"),
    "effectiveTo": _date("effectiveTo", optional=True),
}
CREATE_FIELDS = {**FIELDS, "isActive": Field(*rules.boolean("isActive"), optional=True)}
CHANGES = {"name": http.trim, "donationType": http.upper_trim, "intervalValue": to_number}
STATUS = {"isActive": Field(*rules.boolean("isActive"))}

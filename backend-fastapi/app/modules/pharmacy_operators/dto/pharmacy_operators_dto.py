"""Request validation schema for pharmacy operators."""

import re

from app.core import dto
from app.core.nest_rules import uuid_value
from app.common.pipes.validation import is_email


def _optional(*rules) -> dto.Field:
    return dto.Field(*rules, optional=True)


def _indian_phone(value) -> bool:
    if not isinstance(value, str):
        return False
    digits = re.sub(r"[^0-9]", "", value)
    return len(digits) == 10 or (digits.startswith("91") and len(digits) == 12)


def _text(key: str, maximum: int, minimum: int = 0) -> tuple:
    return dto.string(key, maximum, minimum)


OPERATOR = {
    "name": dto.Field(*_text("name", 160, 2)),
    "hostBranchId": dto.Field(*uuid_value("hostBranchId")),
    "gstin": _optional(
        (lambda v: isinstance(v, str) and bool(re.fullmatch(r"[0-9A-Z]{15}", v)),
         "gstin must be a 15-character GSTIN."),
        (lambda v: isinstance(v, str), "gstin must be a string")),
    "drugLicense20": _optional(*_text("drugLicense20", 120)),
    "drugLicense21": _optional(*_text("drugLicense21", 120)),
    "adminName": dto.Field(*_text("adminName", 120, 2)),
    "adminEmail": dto.Field((is_email, "adminEmail must be an email")),
    "adminPhone": _optional(
        (_indian_phone, "adminPhone must be a valid Indian phone number."),
        *_text("adminPhone", 20)),
    "adminPassword": dto.Field(*_text("adminPassword", 72, 8)),
    "copyMedicineCatalogue": _optional(*dto.boolean("copyMedicineCatalogue")),
}

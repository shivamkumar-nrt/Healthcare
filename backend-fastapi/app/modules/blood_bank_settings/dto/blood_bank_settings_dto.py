"""Request validation schemas for blood bank settings."""

import re

from app.core import dto as rules
from app.core.blood_bank import http
from app.core.dto import Field
from app.core.jsnum import to_number
from app.modules.blood_bank_settings.entity.blood_bank_settings_entity import NULLABLE_NUMBERS


def _number(key: str) -> Field:
    return Field(*rules.number(key, 0, decimals=None), optional=True)


def _codes(key: str) -> Field:
    """@IsArray @ArrayMaxSize(50) @IsString({each: true})."""
    return Field(
        (lambda v: all(isinstance(i, str) for i in (v if isinstance(v, list) else [v])),
         f"each value in {key} must be a string"),
        (lambda v: isinstance(v, list) and len(v) <= 50,
         f"{key} must contain no more than 50 elements"),
        (lambda v: isinstance(v, list), f"{key} must be an array"), optional=True)

FIELDS = {
    "nearExpiryHours": _number("nearExpiryHours"),
    "criticalStockThreshold": http.int_field("criticalStockThreshold", 0),
    "reservationExpiryHours": _number("reservationExpiryHours"),
    "assessmentValidityHours": _number("assessmentValidityHours"),
    "requiredScreeningTestTypes": _codes("requiredScreeningTestTypes"),
    "requiredUnitTestTypes": _codes("requiredUnitTestTypes"),
    "compatibilityMatrix": Field(*http.object_value("compatibilityMatrix"), optional=True),
    "disposalRequireDistinctApprover": Field(
        *rules.boolean("disposalRequireDistinctApprover"), optional=True),
    "disposalRequireDistinctDisposer": Field(
        *rules.boolean("disposalRequireDistinctDisposer"), optional=True),
    "unitNumberPrefix": Field(
        *http.matches("unitNumberPrefix", re.compile(r"^[A-Z0-9]{1,8}\Z"),
                      "unitNumberPrefix must be 1-8 characters of A-Z or 0-9"),
        (lambda v: isinstance(v, str), "unitNumberPrefix must be a string"), optional=True),
}
CHANGES = {key: to_number for key in NULLABLE_NUMBERS}

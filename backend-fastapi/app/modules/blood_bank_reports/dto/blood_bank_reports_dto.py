"""Request validation schemas for the blood bank reports."""

import re

from app.core.blood_bank import http
from app.core.blood_bank.constants import BLOOD_GROUPS
from app.core.dto import Field
from app.core.jsnum import to_number


def _text(key: str, maximum: int, pattern: str | None = None) -> Field:
    rules = http.matches(key, re.compile(pattern),
                         f"{key} must match /{pattern}/ regular expression") if pattern else ()
    return Field(*rules, *http.optional_text(key, maximum).rules, optional=True)


def _date(key: str) -> Field:
    return Field(*http.iso_date(key), optional=True)


def _uuid(key: str) -> Field:
    return http.uuid_field(key, optional=True)


FILTERS = ("from", "to", "bloodBankId", "bloodGroup", "componentCode", "status", "departmentId",
           "doctorUserId", "donorId", "patientId", "unitNumber", "requestNumber",
           "collectionNumber", "reasonCode", "userId", "withinDays")

QUERY = {
    "page": http.int_field("page", 1),
    "limit": http.int_field("limit", 1, 100),
    "sortBy": _text("sortBy", 80),
    "search": _text("search", 100),
    "from": _date("from"),
    "to": _date("to"),
    "bloodBankId": _uuid("bloodBankId"),
    "bloodGroup": http.one_of_field("bloodGroup", BLOOD_GROUPS, optional=True),
    "componentCode": _text("componentCode", 60),
    "status": _text("status", 24, r"^[A-Z_]+$"),
    "departmentId": _uuid("departmentId"),
    "doctorUserId": _uuid("doctorUserId"),
    "donorId": _uuid("donorId"),
    "patientId": _uuid("patientId"),
    "unitNumber": _text("unitNumber", 40),
    "requestNumber": _text("requestNumber", 40),
    "collectionNumber": _text("collectionNumber", 40),
    "reasonCode": _text("reasonCode", 60),
    "userId": _uuid("userId"),
    "withinDays": http.int_field("withinDays", 1, 90),
}
CHANGES = {
    "page": to_number, "limit": to_number, "withinDays": to_number,
    **{key: http.trim for key in ("search", "componentCode", "status", "unitNumber",
                                  "requestNumber", "collectionNumber", "reasonCode")},
}
EXPORT_QUERY = {
    **QUERY,
    "limit": http.int_field("limit", 1, 10000),
    "format": http.one_of_field("format", ("csv",), optional=True),
}

KEY = re.compile(r"^[a-z0-9-]+\Z")
KEY_FIELDS = {"key": Field(
    *http.matches("key", KEY, "key must match /^[a-z0-9-]+$/ regular expression"),
    *http.optional_text("key", 80).rules)}

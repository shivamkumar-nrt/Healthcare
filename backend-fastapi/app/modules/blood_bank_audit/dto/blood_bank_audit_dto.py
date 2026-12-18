"""Request validation schemas for the blood bank audit."""

import re

from app.core.blood_bank import http
from app.core.dto import Field
from app.core.jsnum import to_number


def _text(key: str, maximum: int, pattern: str | None = None) -> Field:
    rules = http.matches(key, re.compile(pattern),
                         f"{key} must match /{pattern}/ regular expression") if pattern else ()
    return Field(*rules, *http.optional_text(key, maximum).rules, optional=True)

QUERY = {
    "page": http.int_field("page", 1),
    "limit": http.int_field("limit", 1, 100),
    "sortBy": _text("sortBy", 80),
    "search": _text("search", 100),
    "entityType": _text("entityType", 120, r"^blood_bank_[a-z0-9_]+$"),
    "entityId": _text("entityId", 255),
    "action": _text("action", 64, r"^[A-Z_]+$"),
    "userId": http.uuid_field("userId", optional=True),
    "from": Field(*http.iso_date("from"), optional=True),
    "to": Field(*http.iso_date("to"), optional=True),
}
CHANGES = {"page": to_number, "limit": to_number,
           **{key: http.trim for key in ("search", "entityType", "entityId", "action")}}

"""Blood bank eligibility request validation schemas."""

import re

from app.core import dto as rules
from app.core.blood_bank import http
from app.core.blood_bank.constants import DONOR_ELIGIBILITY_STATUSES
from app.core.dto import Field


def _unique(value) -> bool:
    """@ArrayUnique: false for anything but a list; objects never equal each other."""
    if not isinstance(value, list):
        return False
    seen = [v for v in value if not isinstance(v, (dict, list))]
    return len(seen) == len({(type(v), v) for v in seen})


_EACH, _MAX, _ARRAY = rules.uuid_list("screeningIds", 50)
_DATE_ONLY = re.compile(r"\A\d{4}-\d{2}-\d{2}\Z", re.ASCII)
FIELDS = {
    "donorId": http.uuid_field("donorId"),
    "bloodBankId": http.uuid_field("bloodBankId"),
    "status": http.one_of_field("status", DONOR_ELIGIBILITY_STATUSES),
    "reason": http.optional_text("reason", 2000),
    "notes": http.optional_text("notes", 2000),
    "deferredUntil": Field(
        *http.matches("deferredUntil", _DATE_ONLY, "deferredUntil must be YYYY-MM-DD"),
        (lambda v: isinstance(v, str), "deferredUntil must be a string"), optional=True),
    "screeningIds": Field(
        _EACH, (_unique, "All screeningIds's elements must be unique"), _MAX, _ARRAY,
        optional=True),
    "donationType": http.optional_text("donationType", 60),
}
CHANGES = {"reason": http.trim, "notes": http.trim, "donationType": http.upper_trim}

"""Request validation schemas for blood_bank_donors."""

import re

from app.core import dto as rules
from app.core.blood_bank import http
from app.core.blood_bank.constants import BLOOD_GROUPS, DONOR_STATUSES
from app.core.dto import Field

_DATE_ONLY = re.compile(r"\A\d{4}-\d{2}-\d{2}\Z", re.ASCII)
_OPTIONAL = {"contactNumber": 30, "address": 1000, "notes": 2000}
FIELDS = {
    "fullName": http.required_text("fullName", 160),
    "dateOfBirth": Field(
        *http.matches("dateOfBirth", _DATE_ONLY, "dateOfBirth must be YYYY-MM-DD"),
        (lambda v: isinstance(v, str), "dateOfBirth must be a string")),
    "gender": http.required_text("gender", 20),
    "bloodGroup": http.one_of_field("bloodGroup", BLOOD_GROUPS),
    **{key: http.optional_text(key, size) for key, size in _OPTIONAL.items()},
}
CREATE_FIELDS = {"patientId": http.uuid_field("patientId", optional=True), **FIELDS}
CHANGES = {**{key: http.trim for key in ("fullName", "gender", *_OPTIONAL)},
           "bloodGroup": http.upper_trim}
STATUS = {"status": Field(*rules.one_of("status", DONOR_STATUSES))}
CHECK_FIELDS = {"bloodBankId": http.uuid_field("bloodBankId"),
                "donationType": http.optional_text("donationType", 60)}
CHECK_CHANGES = {"donationType": http.upper_trim}

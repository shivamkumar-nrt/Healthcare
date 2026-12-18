"""Request validation schemas for blood bank facilities."""

from app.core import dto as rules
from app.core.blood_bank import http
from app.core.blood_bank.constants import BLOOD_BANK_STATUSES
from app.core.dto import Field

_LENGTHS = {"licenseNumber": 120, "address": 1000, "city": 100, "state": 100, "country": 100,
            "contactNumber": 30}
FIELDS = {
    "name": http.required_text("name", 160),
    "branchId": http.uuid_field("branchId", optional=True),
    **{key: http.optional_text(key, size) for key, size in _LENGTHS.items()},
    "email": Field(*http.email_value("email", 160), optional=True),
    "operatingHours": http.optional_text("operatingHours", 255),
    "responsibleOfficer": http.optional_text("responsibleOfficer", 160),
    "configuration": Field(*http.object_value("configuration"), optional=True),
}
CHANGES = {key: http.trim for key in
           ("name", *_LENGTHS, "email", "operatingHours", "responsibleOfficer")}
STATUS = {"status": Field(*rules.one_of("status", BLOOD_BANK_STATUSES))}

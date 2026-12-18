"""Request validation schemas for biomedical masters."""

from app.core import biomedical as bme
from app.core.dto import Field, boolean, integer, string
from app.common.pipes.validation import is_email


def _optional_text(key: str, maximum: int) -> Field:
    return Field(*string(key, maximum), optional=True)


INACTIVE_QUERY = {"all": Field(*boolean("all"), optional=True)}
CATEGORY = {
    "name": Field(*string("name", 120, 2)),
    "description": _optional_text("description", 500),
    "pmIntervalDays": Field(*integer("pmIntervalDays", 1, 1825), optional=True),
    "calibrationIntervalDays": Field(*integer("calibrationIntervalDays", 1, 1825), optional=True),
}
CATEGORY_CHANGES = {"name": bme.trim, "description": bme.empty_to_null}
ACTIVE = {"isActive": Field(*boolean("isActive"))}
VENDOR = {
    "name": Field(*string("name", 200, 2)),
    "contactPerson": _optional_text("contactPerson", 120),
    "phone": Field(*bme.matches("phone", r"[0-9+\-\s()]{6,20}", "Enter a valid phone number"),
                   optional=True),
    "email": Field(
        (lambda v: isinstance(v, str) and len(v) <= 160, "email must be shorter than or equal to"
                                                            " 160 characters"),
        (is_email, "Enter a valid email"), optional=True),
    "address": _optional_text("address", 500),
    "gstin": Field(*bme.matches("gstin", r"[0-9]{2}[A-Z0-9]{13}", "GSTIN must be 15 characters"),
                   optional=True),
    "notes": _optional_text("notes", 1000),
}
VENDOR_CHANGES = {"name": bme.trim, "contactPerson": bme.empty_to_null, "phone": bme.empty_to_null,
                  "email": bme.empty_to_null, "address": bme.empty_to_null,
                  "gstin": bme.upper_or_null, "notes": bme.empty_to_null}
SETTINGS = {
    "expiryAlertDays": Field(*integer("expiryAlertDays", 1, 365)),
    "pmDueSoonDays": Field(*integer("pmDueSoonDays", 1, 90)),
}

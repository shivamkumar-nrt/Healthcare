"""Request validation schemas for the pharmacy POS desk."""

from app.core.pharmacy_http import text_field, uuid_field

HELD_QUERY = {"branchId": uuid_field("branchId", True),
              "pharmacyId": uuid_field("pharmacyId", True)}
DECLINE = {"reason": text_field("reason", 500)}

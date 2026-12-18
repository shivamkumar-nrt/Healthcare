"""Request validation schemas for insurance documents."""

from app.core.insurance import in_field, text_field

VERIFY = {
    "status": in_field("status", ("VERIFIED", "REJECTED")),
    "rejectionReason": text_field("rejectionReason", 2000, optional=True),
}

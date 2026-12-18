"""Request validation schemas for the in-patient pharmacy."""

from app.core.dto import Field, integer, string, uuid_value

ISSUE_FIELDS = {
    "pharmacyId": Field(*uuid_value("pharmacyId")),
    "qty": Field(*integer("qty", 1, 100000)),
    "note": Field(*string("note", 300), optional=True),
}
VOID_FIELDS = {"reason": Field(*string("reason", 300, 5))}

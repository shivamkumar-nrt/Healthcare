"""Request validation schemas for blood-bank masters."""

from app.core import dto as rules
from app.core.blood_bank import http
from app.core.blood_bank.constants import BLOOD_BANK_MASTER_TYPES
from app.core.dto import Field
from app.core.jsnum import to_number

# Type and the server-minted code are what other records reference; they never change.
EDITABLE = {
    "name": http.required_text("name", 160),
    "description": http.optional_text("description", 1000),
    "sortOrder": http.int_field("sortOrder", 0, 100000),
    "isActive": Field(*rules.boolean("isActive"), optional=True),
    "config": Field(*http.object_value("config"), optional=True),
}
FIELDS = {"type": http.one_of_field("type", BLOOD_BANK_MASTER_TYPES), **EDITABLE}
CHANGES = {"name": http.trim, "description": http.trim, "sortOrder": to_number}

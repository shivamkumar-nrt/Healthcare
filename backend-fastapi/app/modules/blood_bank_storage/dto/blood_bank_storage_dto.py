"""Request validation schemas for blood_bank_storage."""

from app.core.blood_bank import http
from app.core.blood_bank.constants import BLOOD_BANK_STATUSES, STORAGE_LOCATION_LEVELS
from app.core.dto import Field

# Bank, level and parent are fixed once created: moving a node would re-home stock.
EDITABLE = {
    "name": http.required_text("name", 160),
    "configuration": Field(*http.object_value("configuration"), optional=True),
}
FIELDS = {
    "bloodBankId": http.uuid_field("bloodBankId"),
    "level": http.one_of_field("level", STORAGE_LOCATION_LEVELS),
    "parentId": http.uuid_field("parentId", optional=True),
    **EDITABLE,
}
CHANGES = {"name": http.trim}
STATUS = {"status": http.one_of_field("status", BLOOD_BANK_STATUSES)}

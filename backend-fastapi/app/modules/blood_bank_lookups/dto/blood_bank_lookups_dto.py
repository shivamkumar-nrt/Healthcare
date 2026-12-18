"""Query validation schemas for blood bank lookups."""

from app.core.blood_bank import http
from app.core.blood_bank.constants import BLOOD_BANK_MASTER_TYPES

SEARCH = {"search": http.optional_text("search", 80)}
SEARCH_CHANGES = {"search": http.trim}
MASTERS_QUERY = {"type": http.one_of_field("type", BLOOD_BANK_MASTER_TYPES)}
STORAGE_QUERY = {"bloodBankId": http.uuid_field("bloodBankId")}

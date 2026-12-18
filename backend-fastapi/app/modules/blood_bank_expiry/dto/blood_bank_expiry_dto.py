"""Query validation schemas for blood bank expiry."""

from app.core.blood_bank import http
from app.core.blood_bank.constants import BLOOD_GROUPS, EXPIRY_EVENT_TYPES
from app.core.dto import Field

_page_fields, CHANGES = http.page_fields()
COMPONENT_QUERY = {
    "bloodBankId": http.uuid_field("bloodBankId", optional=True),
    "bloodGroup": http.one_of_field("bloodGroup", BLOOD_GROUPS, optional=True),
    "componentCode": http.optional_text("componentCode", 60),
    **_page_fields,
}
EVENT_QUERY = {
    "eventType": http.one_of_field("eventType", EXPIRY_EVENT_TYPES, optional=True),
    "bloodBankId": http.uuid_field("bloodBankId", optional=True),
    "from": Field(*http.iso_date("from"), optional=True),
    "to": Field(*http.iso_date("to"), optional=True),
    **_page_fields,
}

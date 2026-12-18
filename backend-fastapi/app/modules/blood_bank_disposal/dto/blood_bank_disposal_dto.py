"""Request validation schemas for blood bank disposals."""

from app.core.blood_bank import http
from app.core.blood_bank.constants import BLOOD_GROUPS, DISPOSAL_STATUSES
from app.core.dto import Field, string

PAGE_FIELDS, QUERY_CHANGES = http.page_fields()
# class-validator reports a subclass's fields before the inherited page fields.
QUERY_FIELDS = {
    "status": http.one_of_field("status", DISPOSAL_STATUSES, optional=True),
    "reasonCode": http.optional_text("reasonCode", 60),
    "bloodBankId": http.uuid_field("bloodBankId", optional=True),
    "bloodGroup": http.one_of_field("bloodGroup", BLOOD_GROUPS, optional=True),
    **{key: Field(*http.iso_date(key), optional=True)
       for key in ("requestedFrom", "requestedTo", "disposedFrom", "disposedTo")},
    **PAGE_FIELDS,
}
FIELDS = {
    "componentId": http.uuid_field("componentId", optional=True),
    "unitId": http.uuid_field("unitId", optional=True),
    "reasonCode": Field(*string("reasonCode", 60, 1)),
    "category": http.optional_text("category", 80),
    "remarks": http.optional_text("remarks", 2000),
    "supportingFileId": http.uuid_field("supportingFileId", optional=True),
}
CHANGES = {"reasonCode": http.trim, "category": http.trim, "remarks": http.trim}
DECISION = {"remarks": http.optional_text("remarks", 2000)}
REJECT = {"reason": Field(*string("reason", 2000, 3))}

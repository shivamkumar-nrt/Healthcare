"""Request validation schemas for blood_bank_wastage."""

from app.core.blood_bank import http
from app.core.blood_bank.constants import BLOOD_GROUPS, WASTAGE_STATUSES
from app.core.dto import Field, string
from app.core.jsnum import to_number

PAGE_FIELDS, QUERY_CHANGES = http.page_fields()
GROUP = http.one_of_field("bloodGroup", BLOOD_GROUPS, optional=True)
# class-validator reports a subclass's fields before the inherited page fields.
QUERY_FIELDS = {
    "reasonCode": http.optional_text("reasonCode", 60),
    "bloodBankId": http.uuid_field("bloodBankId", optional=True),
    "bloodGroup": GROUP,
    "componentCode": http.optional_text("componentCode", 60),
    "status": http.one_of_field("status", WASTAGE_STATUSES, optional=True),
    "wastedFrom": Field(*http.iso_date("wastedFrom"), optional=True),
    "wastedTo": Field(*http.iso_date("wastedTo"), optional=True),
    **PAGE_FIELDS,
}
FIELDS = {
    "componentId": http.uuid_field("componentId", optional=True),
    "unitId": http.uuid_field("unitId", optional=True),
    "bloodBankId": http.uuid_field("bloodBankId", optional=True),
    "componentCode": http.optional_text("componentCode", 60),
    "bloodGroup": GROUP,
    "volumeMl": http.int_field("volumeMl", 1, 5000),
    "reasonCode": Field(*string("reasonCode", 60, 1)),
    "wastedAt": Field(*http.iso_date("wastedAt")),
    "disposalId": http.uuid_field("disposalId", optional=True),
    "remarks": http.optional_text("remarks", 2000),
}
CHANGES = {"componentCode": http.trim, "volumeMl": to_number, "reasonCode": http.trim,
           "remarks": http.trim}
REJECT = {"reason": Field(*string("reason", 2000, 3))}

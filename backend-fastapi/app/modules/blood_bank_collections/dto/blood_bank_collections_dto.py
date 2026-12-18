"""Request validation schemas for blood bank collections."""

from app.core import dto as rules
from app.core.blood_bank import http
from app.core.blood_bank.constants import BLOOD_GROUPS, COLLECTION_STATUSES
from app.core.dto import Field
from app.core.jsnum import to_number

_PAGE_FIELDS, QUERY_CHANGES = http.page_fields(60, False)
# class-validator reports the DTO's own fields before those of its page base class.
QUERY = {
    "bloodBankId": http.uuid_field("bloodBankId", optional=True),
    "donorId": http.uuid_field("donorId", optional=True),
    "status": http.one_of_field("status", COLLECTION_STATUSES, optional=True),
    "bloodGroup": http.one_of_field("bloodGroup", BLOOD_GROUPS, optional=True),
    "collector": http.uuid_field("collector", optional=True),
    "from": Field(*http.iso_date("from"), optional=True),
    "to": Field(*http.iso_date("to"), optional=True),
    **_PAGE_FIELDS,
}

FIELDS = {
    "donorId": http.uuid_field("donorId"),
    "bloodBankId": http.uuid_field("bloodBankId"),
    "assessmentId": http.uuid_field("assessmentId"),
    "collectionType": http.optional_text("collectionType", 60),
    "donationType": http.optional_text("donationType", 60),
    "volumeMl": http.int_field("volumeMl", 1, 5000, optional=False),
    "collectedAt": Field(*http.iso_date("collectedAt"), optional=True),
    "collectorUserId": http.uuid_field("collectorUserId", optional=True),
    "equipmentReference": http.optional_text("equipmentReference", 120),
    "notes": http.optional_text("notes", 2000),
}
CHANGES = {
    **{key: http.trim for key in
       ("collectionType", "donationType", "equipmentReference", "notes")},
    "volumeMl": to_number,
}
ABORT = {"reason": Field(*rules.string("reason", 1000, 3))}

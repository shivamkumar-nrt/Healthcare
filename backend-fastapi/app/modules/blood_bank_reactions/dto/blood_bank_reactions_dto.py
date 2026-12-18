"""Blood bank reactions request validation schemas."""

from app.core.blood_bank import http
from app.core.blood_bank.constants import REACTION_INVESTIGATION_STATUSES
from app.core.dto import Field

PAGE_FIELDS, QUERY_CHANGES = http.page_fields()
STATUS = http.one_of_field("investigationStatus", REACTION_INVESTIGATION_STATUSES,
                           optional=True)
# class-validator reports a subclass's fields before the inherited page fields.
QUERY_FIELDS = {
    "investigationStatus": STATUS,
    "transfusionId": http.uuid_field("transfusionId", optional=True),
    "patientId": http.uuid_field("patientId", optional=True),
    "unitId": http.uuid_field("unitId", optional=True),
    "category": http.optional_text("category", 60),
    **PAGE_FIELDS,
}
FIELDS = {
    "transfusionId": http.uuid_field("transfusionId"),
    "occurredAt": Field(*http.iso_date("occurredAt")),
    "category": http.optional_text("category", 60),
    "notes": http.optional_text("notes", 4000),
}
EDITABLE = {
    "investigationStatus": STATUS,
    "resolution": http.optional_text("resolution", 4000),
    "notes": http.optional_text("notes", 4000),
}
CHANGES = {"category": http.trim, "notes": http.trim, "resolution": http.trim}

"""Request and query validation schemas for transfusions."""

from app.core.blood_bank import http
from app.core.blood_bank.constants import TRANSFUSION_STATUSES
from app.core.dto import Field, string

PAGE_FIELDS, QUERY_CHANGES = http.page_fields()
# class-validator reports a subclass's fields before the inherited page fields.
QUERY_FIELDS = {
    "status": http.one_of_field("status", TRANSFUSION_STATUSES, optional=True),
    "patientId": http.uuid_field("patientId", optional=True),
    "requestId": http.uuid_field("requestId", optional=True),
    "issueId": http.uuid_field("issueId", optional=True),
    **PAGE_FIELDS,
}
FIELDS = {
    "issueId": http.uuid_field("issueId"),
    "startedAt": Field(*http.iso_date("startedAt"), optional=True),
    "remarks": http.optional_text("remarks", 2000),
}
CHANGES = {"remarks": http.trim}
MONITORING = {
    "observation": Field(*http.object_value("observation")),
    "recordedAt": Field(*http.iso_date("recordedAt"), optional=True),
}
STOP = {"reason": Field(*string("reason", 1000, 3))}
STOP_CHANGES = {"reason": http.trim}

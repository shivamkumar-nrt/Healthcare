"""Request validation schemas for blood bank issues."""

from app.core.blood_bank import http
from app.core.blood_bank.constants import ISSUE_STATUSES
from app.core.dto import Field, string

FIELDS = {
    "reservationId": http.uuid_field("reservationId"),
    "receivingDepartmentId": http.uuid_field("receivingDepartmentId", optional=True),
    "receivedByName": http.optional_text("receivedByName", 160),
    "remarks": http.optional_text("remarks", 2000),
    "authorizedByUserId": http.uuid_field("authorizedByUserId", optional=True),
    "idempotencyKey": Field(*string("idempotencyKey", 80, 8), optional=True),
}
CHANGES = {key: http.trim for key in ("receivedByName", "remarks", "idempotencyKey")}

PAGE, PAGE_CHANGES = http.page_fields()
LIST = {
    "status": http.one_of_field("status", ISSUE_STATUSES, optional=True),
    **{key: http.uuid_field(key, optional=True)
       for key in ("requestId", "componentId", "patientId")},
    "returnable": http.one_of_field("returnable", ("true", "false"), optional=True),
    **PAGE,
}

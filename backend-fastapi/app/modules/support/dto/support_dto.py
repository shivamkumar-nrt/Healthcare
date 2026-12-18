"""Request validation schemas for support tickets."""

from app.core.dto import Field, enum_of, string, uuid_value
from app.common.pipes.validation import is_email

MAX_FILE_BYTES = 10 * 1024 * 1024
PRIORITIES = ("low", "medium", "high", "urgent")
CATEGORIES = ("technical", "billing", "general", "feature_request")
STATUSES = ("open", "in_progress", "resolved", "closed")

TICKET_FIELDS = {
    "subject": Field(*string("subject", 200, 2)),
    "description": Field(
        (lambda v: isinstance(v, str) and len(v) >= 2,
         "description must be longer than or equal to 2 characters"),
        (lambda v: isinstance(v, str), "description must be a string"),
    ),
    "priority": Field(*enum_of("priority", PRIORITIES), optional=True),
    "category": Field(*enum_of("category", CATEGORIES), optional=True),
    "requesterName": Field(*string("requesterName", 160), optional=True),
    "requesterEmail": Field(
        (lambda v: isinstance(v, str) and len(v) <= 255,
         "requesterEmail must be shorter than or equal to 255 characters"),
        (is_email, "requesterEmail must be an email"),
        optional=True,
    ),
}
ADMIN_TICKET_FIELDS = {"tenantId": Field(*uuid_value("tenantId")), **TICKET_FIELDS}
MESSAGE_FIELDS = {
    "message": Field(
        (lambda v: isinstance(v, str) and len(v) >= 1,
         "message must be longer than or equal to 1 characters"),
        (lambda v: isinstance(v, str), "message must be a string"),
    ),
    "isInternal": Field(
        (lambda v: isinstance(v, bool), "isInternal must be a boolean value"), optional=True),
}
UPDATE_FIELDS = {
    "status": Field(*enum_of("status", STATUSES), optional=True),
    "priority": Field(*enum_of("priority", PRIORITIES), optional=True),
    "assignedToUserId": Field(
        (lambda v: isinstance(v, str), "assignedToUserId must be a string"), optional=True),
}
PATIENT_TICKET_FIELDS = {
    "subject": Field(*string("subject", 200, 3)),
    "message": Field(*string("message", 5000, 10)),
    "category": Field(*enum_of("category", CATEGORIES), optional=True),
}
PATIENT_MESSAGE_FIELDS = {"message": Field(*string("message", 5000, 1))}

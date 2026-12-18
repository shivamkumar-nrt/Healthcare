"""Request validation schemas for email templates."""

from app.core.dto import Field, boolean, one_of, string
from app.common.pipes.validation import is_email
from app.modules.email_templates.entity.email_templates_entity import DATA


def _is_string(key: str) -> tuple:
    return (lambda v: isinstance(v, str), f"{key} must be a string")


def _address(key: str) -> Field:
    return Field(
        (lambda v: isinstance(v, str) and len(v) <= 120,
         f"{key} must be shorter than or equal to 120 characters"),
        (is_email, f"{key} must be an email"),
        optional=True)


PREVIEW_FIELDS = {
    "identifier": Field(*one_of("identifier", tuple(DATA["identifiers"]))),
    "layoutKey": Field(*one_of("layoutKey", tuple(DATA["layoutValues"]))),
    "subject": Field(*string("subject", 200)),
    "fromName": Field(*string("fromName", 120), optional=True),
    "fromEmail": _address("fromEmail"),
    "replyTo": _address("replyTo"),
    "previewText": Field(*string("previewText", 200), optional=True),
    "htmlContent": Field(_is_string("htmlContent")),
}
FIELDS = {
    "name": Field(*string("name", 120)),
    **PREVIEW_FIELDS,
    "category": Field(*string("category", 64)),
    "status": Field(*string("status", 32)),
    "isActive": Field(*boolean("isActive")),
}

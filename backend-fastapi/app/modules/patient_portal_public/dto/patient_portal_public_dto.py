"""Request validation schemas for the public portal routes."""

from fastapi import Request

from app.core.dto import Field, enum_of, string, uuid_value
from app.core.jsdate import is_iso8601
from app.common.pipes.validation import is_email
from app.modules.patient_portal_public.entity.patient_portal_public_entity import VISIT_TYPES

__all__ = ["VISIT_TYPES", "DATE", "AVAILABILITY", "ENQUIRY", "query_of"]

DATE = Field((lambda v: isinstance(v, str) and is_iso8601(v),
              "appointmentDate must be a valid ISO 8601 date string"))
AVAILABILITY = {
    "doctorId": Field(*uuid_value("doctorId")),
    "branchId": Field(*uuid_value("branchId")),
    "appointmentDate": DATE,
    "visitType": Field(*enum_of("visitType", VISIT_TYPES), optional=True),
}
ENQUIRY = {
    "name": Field(*string("name", 160, 1)),
    "email": Field(
        (lambda v: isinstance(v, str) and len(v) <= 320,
         "email must be shorter than or equal to 320 characters"),
        (is_email, "email must be an email")),
    "phone": Field(*string("phone", 40), optional=True),
    "subject": Field(*string("subject", 200, 1)),
    "message": Field(*string("message", 2000, 1)),
}


def query_of(request: Request) -> dict:
    """A repeated parameter arrives as a list, which the DTO then refuses."""
    params = request.query_params
    return {k: v[0] if len(v := params.getlist(k)) == 1 else v for k in params}

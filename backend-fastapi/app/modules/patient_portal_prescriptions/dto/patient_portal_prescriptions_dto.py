"""Request validation for the patient portal prescription reorder."""

import re

from app.core.dto import Field, one_of, string
from app.modules.patient_portal_prescriptions.entity.patient_portal_prescriptions_entity import PHONE


def reorder_fields(body: dict) -> dict:
    """deliveryAddress is validated only when the patient asks for delivery (@ValidateIf)."""
    address = Field(
        (lambda v: isinstance(v, str) and len(v) <= 500,
         "deliveryAddress must be shorter than or equal to 500 characters"),
        (lambda v: isinstance(v, str) and len(v) >= 8, "Enter the full delivery address."),
        (lambda v: isinstance(v, str), "deliveryAddress must be a string"))
    return {
        "note": Field(*string("note", 500), optional=True),
        "fulfilmentMode": Field(*one_of("fulfilmentMode", ("pickup", "delivery")), optional=True),
        "deliveryAddress": address if body.get("fulfilmentMode") == "delivery"
        else Field(optional=True),
        "deliveryPhone": Field(
            (lambda v: isinstance(v, str) and re.fullmatch(PHONE, v) is not None,
             "Enter a 10-digit Indian mobile number."),
            (lambda v: isinstance(v, str), "deliveryPhone must be a string"), optional=True),
    }

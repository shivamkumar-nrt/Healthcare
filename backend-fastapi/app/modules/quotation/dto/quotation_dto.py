"""Request validation schemas for quotations."""

from app.core import dto, iso_dates
from app.core.nest_rules import uuid_value
from app.modules.quotation.entity.quotation_entity import CHANNELS


def _optional(*rules) -> dto.Field:
    return dto.Field(*rules, optional=True)


ITEM = {
    "procedureId": _optional(*uuid_value("procedureId")),
    "procedureName": dto.Field(*dto.string("procedureName", 200)),
    "category": dto.Field(*dto.string("category", 80)),
    "sittings": dto.Field(*dto.integer("sittings", 1)),
    "gapDays": _optional(*dto.integer("gapDays", 0)),
    "costPerSitting": dto.Field(*dto.number("costPerSitting", 0, decimals=None)),
    "discountType": dto.Field(*dto.one_of("discountType", ("percent", "fixed"))),
    "discountValue": _optional(*dto.number("discountValue", 0, decimals=None)),
    "discountReason": _optional(*dto.string("discountReason", 200)),
    "gstPercent": dto.Field(*dto.number("gstPercent", 0, decimals=None)),
}
QUOTATION = {
    "patientId": dto.Field(*uuid_value("patientId")),
    "consultationAppointmentId": _optional(*uuid_value("consultationAppointmentId")),
    "suggestedByDoctorId": _optional(*uuid_value("suggestedByDoctorId")),
    "preparedByStaffId": _optional(*uuid_value("preparedByStaffId")),
    "validityPreset": _optional(*dto.string("validityPreset", 10)),
    "validUntil": _optional(*iso_dates.rule("validUntil")),
    "amountPaid": _optional(*dto.number("amountPaid", 0, decimals=None)),
    "notes": _optional((lambda v: isinstance(v, str), "notes must be a string")),
    "items": dto.Field(
        (lambda v: isinstance(v, list) and len(v) >= 1, "items must contain at least 1 elements"),
        (lambda v: isinstance(v, list), "items must be an array"),
        (lambda v: v is None or isinstance(v, (list, dict)),
         "each value in nested property items must be either object or array"),
        items=ITEM,
    ),
}
SHARE = {"channel": dto.Field(*dto.one_of("channel", CHANNELS))}

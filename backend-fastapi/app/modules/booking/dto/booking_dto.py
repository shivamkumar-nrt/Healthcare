"""Request validation schemas for the booking routes."""

from app.core.dto import Field, boolean, integer, one_of, string, uuid_value
from app.modules.booking.dto.booking_iso_rule_dto import iso_date
from app.modules.booking.service.booking_providers_service import CONDITIONS


def _iso_date(key: str) -> Field:
    return Field(*iso_date(key), optional=True)


def _whole(key: str, low: int, optional: bool = True) -> Field:
    return Field(*integer(key, low), optional=optional)


PROVIDER_QUERY = {
    "type": Field(*one_of("type", tuple(CONDITIONS)), optional=True),
    "branchId": Field(*uuid_value("branchId"), optional=True),
}
PACKAGE = {
    "packageName": Field(*string("packageName", 160)),
    "sittingsPurchased": _whole("sittingsPurchased", 1, optional=False),
    "gapDays": _whole("gapDays", 0),
    "validityDays": _whole("validityDays", 1),
    "price": _whole("price", 0),
    "packageId": Field(*uuid_value("packageId"), optional=True),
    "packageCode": Field(*string("packageCode", 40), optional=True),
    "departmentId": Field(*uuid_value("departmentId"), optional=True),
    "assignedDoctorId": Field(*uuid_value("assignedDoctorId"), optional=True),
    "assignedDoctorName": Field(*string("assignedDoctorName", 160), optional=True),
    "purchaseDate": _iso_date("purchaseDate"),
    "notes": Field((lambda v: isinstance(v, str), "notes must be a string"), optional=True),
}
SITTING = {
    "scheduledDate": _iso_date("scheduledDate"),
    "gapOverride": Field(*boolean("gapOverride"), optional=True),
}

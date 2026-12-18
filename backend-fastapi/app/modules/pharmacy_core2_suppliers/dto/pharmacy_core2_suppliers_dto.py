"""Request validation schemas for suppliers and outside doctors."""

from app.core import dto
from app.core.jsdate import is_iso8601
from app.common.pipes.validation import is_email, is_india_phone
from app.modules.pharmacy_core2_suppliers.entity.pharmacy_core2_suppliers_entity import DOCTOR_TEXT, LICENCES


def _text(key, maximum, optional=True):
    return dto.Field(*dto.string(key, maximum), optional=optional)


def _date(key):
    return dto.Field((is_iso8601, f"{key} must be a valid ISO 8601 date string"), optional=True)


SUPPLIER_FIELDS = {
    "name": dto.Field(*dto.string("name", 255, 2)),
    "contactPerson": _text("contactPerson", 255),
    "phone": dto.Field((is_india_phone, "phone must be a valid Indian phone number."),
                       *dto.string("phone", 40), optional=True),
    "email": dto.Field(
        (lambda v: isinstance(v, str) and len(v) <= 255,
         "email must be shorter than or equal to 255 characters"),
        (is_email, "email must be an email"), optional=True),
    "address": _text("address", 2000), "gstin": _text("gstin", 30),
    **{key: _text(key, 120) for key in LICENCES},
    "drugLicenseValidUpto": _date("drugLicenseValidUpto"),
    "status": dto.Field(*dto.one_of("status", ("Active", "Inactive")), optional=True),
    "rating": dto.Field(*dto.number("rating", 0, None, None), optional=True),
    "totalOrders": dto.Field(*dto.integer("totalOrders", 0), optional=True),
    "lastOrderDate": _date("lastOrderDate"), "paymentTerms": _text("paymentTerms", 120),
    "creditDays": dto.Field(*dto.integer("creditDays", 0, 365), optional=True),
    "creditLimit": dto.Field(*dto.number("creditLimit", 0, None, None), optional=True),
    "isActive": dto.Field(*dto.boolean("isActive"), optional=True),
}

_NAME = (
    (lambda v: isinstance(v, str) and len(v) <= 160,
     "name must be shorter than or equal to 160 characters"),
    (lambda v: v not in (None, ""), "name should not be empty"),
    (lambda v: isinstance(v, str), "name must be a string"))
CREATE_DOCTOR = {"name": dto.Field(*_NAME), **{k: _text(k, n) for k, n in DOCTOR_TEXT}}
UPDATE_DOCTOR = {
    "isActive": dto.Field(*dto.boolean("isActive"), optional=True),
    "name": dto.Field(*_NAME, optional=True),
    **{k: _text(k, n) for k, n in DOCTOR_TEXT},
}
DOCTOR_QUERY = {"search": _text("search", 80),
                "includeInactive": dto.Field(*dto.boolean("includeInactive"), optional=True)}

OPTION_FIELDS = {"includeInactive": dto.Field(*dto.boolean("includeInactive"), optional=True)}
TRIMMED = ("name", "registrationNo", "qualification", "phone", "clinicName")

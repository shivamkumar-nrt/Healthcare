"""Request validation schemas for godowns and pharmacy counters."""

import unicodedata

from app.core import dto
from app.common.pipes.validation import is_email, is_india_phone
from app.modules.pharmacy_core2_locations.entity.pharmacy_core2_locations_entity import MODES


def _text(key, maximum, optional=True):
    return dto.Field(*dto.string(key, maximum), optional=optional)


def _flag(key):
    return dto.Field(*dto.boolean(key), optional=True)


def _uuid(key, optional=True):
    return dto.Field(*dto.uuid_value(key), optional=optional)


ANY_TEXT = dto.Field((lambda v: isinstance(v, str), "description must be a string"), optional=True)

WAREHOUSE_FIELDS = {
    "name": _text("name", 255, False), "code": _text("code", 40), "description": ANY_TEXT,
    "branchId": _uuid("branchId"), "contactPerson": _text("contactPerson", 255),
    "phone": _text("phone", 40), "email": _text("email", 255),
    "managerName": _text("managerName", 255), "managerEmail": _text("managerEmail", 255),
    "managerPhone": _text("managerPhone", 40), "isActive": _flag("isActive"),
    "isDefault": _flag("isDefault"),
}


def _has_letter_or_digit(value) -> bool:
    return isinstance(value, str) and any(unicodedata.category(c)[0] in "LN" for c in value)


def _phone(key):
    return dto.Field(
        (is_india_phone, f"{key} must be a valid Indian phone number."),
        *dto.string(key, 40), optional=True)


def _email(key):
    return dto.Field((is_email, f"{key} must be a valid email address."),
                     *dto.string(key, 255), optional=True)


PHARMACY_FIELDS = {
    "name": dto.Field(
        (_has_letter_or_digit, "name must contain a letter or a digit."),
        (lambda v: isinstance(v, str) and len(v) <= 255,
         "name must be shorter than or equal to 255 characters"),
        (lambda v: isinstance(v, str) and len(v) >= 2, "name must be at least 2 characters."),
        (lambda v: isinstance(v, str), "name must be a string")),
    "code": _text("code", 40), "description": ANY_TEXT, "branchId": _uuid("branchId", False),
    "stockMode": dto.Field(*dto.one_of("stockMode", MODES), optional=True),
    "warehouseId": _uuid("warehouseId"), "parentPharmacyId": _uuid("parentPharmacyId"),
    "allowDirectPurchase": _flag("allowDirectPurchase"),
    "contactPerson": _text("contactPerson", 255), "phone": _phone("phone"),
    "email": _email("email"), "managerName": _text("managerName", 255),
    "managerEmail": _email("managerEmail"), "managerPhone": _phone("managerPhone"),
    "isActive": _flag("isActive"), "isDefault": _flag("isDefault"),
}

"""Request validation schemas for the pharmacy catalogue masters."""

import re

from app.core.dto import Field, boolean, integer, number, one_of, string, uuid_value
from app.core.jsnum import to_number
from app.common.pipes.validation import is_email
from app.modules.pharmacy_core_masters.entity.pharmacy_core_masters_entity import KINDS, MEASURES

def _opt(rules) -> Field:
    return Field(*rules, optional=True)


def _matches(key: str, pattern: str, message: str) -> Field:
    return Field(
        (lambda v: isinstance(v, str) and bool(re.fullmatch(pattern, v, re.ASCII)), message),
        (lambda v: isinstance(v, str), f"{key} must be a string"), optional=True)


DETAILS = {
    "legalName": _opt(string("legalName", 200)),
    "gstin": _matches("gstin", r"\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]",
                      "GSTIN must be 15 characters, like 24AADCS3124K1ZN."),
    "pan": _matches("pan", r"[A-Z]{5}\d{4}[A-Z]", "PAN must be 10 characters, like AADCS3124K."),
    "tin": _matches("tin", r"[A-Z\d]{1,20}", "TIN may only contain letters and digits (up to 20)."),
    "cin": _matches("cin", r"[LU]\d{5}[A-Z]{2}\d{4}[A-Z]{3}\d{6}",
                    "CIN must be 21 characters, like L24230GJ1993PLC019050."),
    "drugLicense": _opt(string("drugLicense", 120)),
    "contactPerson": _opt(string("contactPerson", 120)),
    "phone": _matches("phone", r"\+?[\d\s()-]{6,20}",
                      "Phone may only contain digits, spaces, brackets, - and a leading +."),
    "email": Field(
        (lambda v: isinstance(v, str) and len(v) <= 255,
         "email must be shorter than or equal to 255 characters"),
        (is_email, "Enter a valid e-mail address."), optional=True),
    "website": _opt(string("website", 255)),
    "address": _opt(string("address", 500)),
    "city": _opt(string("city", 80)),
    "stateCode": _matches("stateCode", r"\d{2}", "State must be a 2-digit GST state code."),
    "pincode": _matches("pincode", r"[1-9]\d{5}", "PIN code must be 6 digits."),
}
_DETAILS_FIELD = Field(
    (lambda v: isinstance(v, (dict, list)),
     "nested property details must be either object or array"), optional=True, items=DETAILS)
_SHARED = {
    "code": _opt(string("code", 40)),
    "description": _opt(string("description", 255)),
    "parentId": _opt(uuid_value("parentId")),
    "manufacturerId": _opt(uuid_value("manufacturerId")),
    "unitMeasure": _opt(one_of("unitMeasure", MEASURES)),
    "baseUnitId": _opt(uuid_value("baseUnitId")),
    "factorToBase": _opt(number("factorToBase", 0.0001, decimals=4)),
    "details": _DETAILS_FIELD,
    "sortOrder": _opt(integer("sortOrder", 0, 9999)),
}
CREATE = {"kind": Field(*one_of("kind", KINDS)), "name": Field(*string("name", 160)), **_SHARED}
UPDATE = {"name": _opt(string("name", 160)), **_SHARED, "isActive": _opt(boolean("isActive"))}
QUERY = {
    "kind": Field(*one_of("kind", KINDS)),
    "search": _opt(string("search", 160)),
    "includeRetired": _opt(boolean("includeRetired")),
    "parentId": _opt(uuid_value("parentId")),
    "page": _opt(integer("page", 1)),
    "limit": _opt(integer("limit", 1, 200)),
}
CONVERT = {"quantity": Field(*number("quantity", 0, decimals=4)),
           "fromUnitId": Field(*uuid_value("fromUnitId")), "toUnitId": Field(*uuid_value("toUnitId"))}
MERGE = {"intoId": Field(*uuid_value("intoId"))}


def transform(body: dict) -> dict:
    """The DTOs' class-transformer step: numbers, booleans and the tidied company details."""
    body = dict(body)
    for key in ("factorToBase", "sortOrder"):
        if body.get(key) is not None:
            body[key] = to_number(body[key])
    if body.get("isActive") is not None:
        body["isActive"] = bool(body["isActive"])
    if isinstance(body.get("details"), dict):
        details = dict(body["details"])
        for key, value in list(details.items()):
            if key in DETAILS and isinstance(value, str):
                value = value.strip()
                if key in ("gstin", "pan", "tin", "cin"):
                    value = value.upper()
                details[key] = value or None
        body["details"] = details
    return body

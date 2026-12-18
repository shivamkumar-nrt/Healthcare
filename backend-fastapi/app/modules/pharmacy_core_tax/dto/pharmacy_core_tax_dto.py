"""Request validation schemas for HSN, tax rates and the GST profile."""

import re

from app.core.dto import Field, boolean, integer, number, string, uuid_value
from app.core.iso8601 import date_string

DELIVERY_RATES = (0, 5, 12, 18, 28)


def _opt(rules) -> Field:
    return Field(*rules, optional=True)


def _text(key: str, maximum: int) -> Field:
    return _opt(string(key, maximum))


def _pattern(pattern: str, message: str, key: str | None = None, flags: int = 0) -> Field:
    rules = [(lambda v: isinstance(v, str) and bool(re.fullmatch(pattern, v, re.ASCII | flags)),
              message)]
    if key:
        rules.append((lambda v: isinstance(v, str), f"{key} must be a string"))
    return Field(*rules, optional=True)


HSN_QUERY = {"code": _text("code", 20)}
VALUATION_QUERY = {"category": _text("category", 120),
                   "pharmacyId": _opt(uuid_value("pharmacyId")),
                   "warehouseId": _opt(uuid_value("warehouseId")),
                   "branchId": _opt(uuid_value("branchId"))}
RATE_QUERY = {"hsnCode": _text("hsnCode", 20), "asOf": _opt(date_string("asOf")),
              "includeInactive": _opt(boolean("includeInactive"))}
RATE_CREATE = {
    "hsnCode": Field(*string("hsnCode", 20)), "description": _text("description", 255),
    "ratePercent": Field(*number("ratePercent", 0, 100, decimals=None)),
    "cessPercent": _opt(number("cessPercent", 0, 100, decimals=None)),
    "isExempt": _opt(boolean("isExempt")),
    "effectiveFrom": Field(*date_string("effectiveFrom")), "notes": _text("notes", 2000),
}
RATE_UPDATE = {"description": _text("description", 255), "isActive": _opt(boolean("isActive")),
               "notes": _text("notes", 2000)}
PROFILE_QUERY = {"branchId": _opt(uuid_value("branchId"))}
PROFILE_BODY = {
    "branchId": _opt(uuid_value("branchId")),
    "legalName": Field(*string("legalName", 255)), "tradeName": _text("tradeName", 255),
    "gstin": _pattern(r"\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d][Zz][A-Z\d]",
                      "GSTIN must be 15 characters: 2 state digits, a 10-character PAN, then"
                      " entity code, Z and a checksum."),
    "stateCode": _pattern(r"\d{2}", "State code must be two digits."),
    "addressLine": _text("addressLine", 1000), "city": _text("city", 120),
    "state": _text("state", 120), "pincode": _text("pincode", 12),
    "drugLicense20B": _text("drugLicense20B", 120), "drugLicense21B": _text("drugLicense21B", 120),
    "drugLicense20": _text("drugLicense20", 120), "drugLicense21": _text("drugLicense21", 120),
    "invoiceTerms": _text("invoiceTerms", 2000),
    "cin": _pattern(r"[LU][0-9]{5}[A-Z]{2}[0-9]{4}[A-Z]{3}[0-9]{6}",
                    "CIN is 21 characters, e.g. U85320DL2017PTC322727.", "cin", re.IGNORECASE),
    "upiId": _pattern(r"[A-Za-z0-9._-]{2,64}@[A-Za-z][A-Za-z0-9.-]{1,63}",
                      "UPI ID looks like name@bank, e.g. twachapharmacy@okhdfcbank.", "upiId"),
    "invoicePrefix": _text("invoicePrefix", 12),
    "priceIncludesGst": _opt(boolean("priceIncludesGst")),
    "roundToRupee": _opt(boolean("roundToRupee")),
    "hsnDigits": _opt(integer("hsnDigits", 2, 8)),
    "deliveryChargeGstPercent": Field(
        (lambda v: not isinstance(v, bool) and v in DELIVERY_RATES,
         "deliveryChargeGstPercent must be one of the following values: 0, 5, 12, 18, 28"),
        optional=True),
    "eInvoiceEnabled": _opt(boolean("eInvoiceEnabled")), "isActive": _opt(boolean("isActive")),
}

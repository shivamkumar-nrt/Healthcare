"""IPD billing request validation schemas."""

import re

from app.core.dto import Field, number, one_of, string, uuid_value
from app.modules.ipd_billing.entity.ipd_billing_entity import MAX_MONEY, METHODS


def _text(key: str, maximum: int, minimum: int = 0, optional: bool = False) -> Field:
    return Field(*string(key, maximum, minimum), optional=optional)


def _money(key: str, low: float = 0.01, high: float = MAX_MONEY, decimals: int = 2,
           optional: bool = False) -> Field:
    return Field(*number(key, low, high, decimals), optional=optional)


_DATE = re.compile(r"\d{4}-\d{2}-\d{2}", re.ASCII)

CHARGE_FIELDS = {
    "chargeType": Field(*one_of("chargeType", ("Procedure", "Lab", "Radiology", "Pharmacy",
                                               "Consumable", "Other"))),
    "description": _text("description", 255, 3),
    "qty": _money("qty", 0.001, 10000, 3),
    "rate": _money("rate"),
    "gstPercent": _money("gstPercent", 0, 100, optional=True),
    "serviceDate": Field(
        (lambda v: isinstance(v, str) and bool(_DATE.fullmatch(v)),
         "serviceDate must match /^\\d{4}-\\d{2}-\\d{2}$/ regular expression"), optional=True),
    "note": _text("note", 300, optional=True),
}
REVERSE = {"reason": _text("reason", 300, 5)}
ENTRY = {
    "amount": _money("amount"),
    "method": Field(*one_of("method", METHODS)),
    "reference": _text("reference", 80, optional=True),
    "note": _text("note", 300, optional=True),
}
REFUND = {**ENTRY, "note": _text("note", 300, 5)}
PAY = {
    "amount": _money("amount"),
    "method": Field(*one_of("method", (*METHODS, "Deposit"))),
    "payer": Field(*one_of("payer", ("Patient", "Corporate")), optional=True),
    "reference": _text("reference", 80, optional=True),
    "note": _text("note", 300, optional=True),
}
ISSUE = {"billType": Field(*one_of("billType", ("Interim", "Final")))}
# class-validator reports a DTO's own fields before inherited ones.
DISCOUNTED = {"discountAmount": _money("discountAmount"),
              "discountReason": _text("discountReason", 300, 5), **ISSUE}
UPSERT = {
    "chargeType": Field(*one_of("chargeType", ("DoctorVisit", "Nursing"))),
    "doctorId": Field(*uuid_value("doctorId"), optional=True),
    "ratePerDay": _money("ratePerDay", 0),
    "gstPercent": _money("gstPercent", 0, 100, optional=True),
}

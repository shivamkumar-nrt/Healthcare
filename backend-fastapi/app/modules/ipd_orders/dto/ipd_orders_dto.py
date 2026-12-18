"""Request validation schemas for IPD orders."""

from app.core.dto import Field, integer, number, one_of, string, uuid_value
from app.core.iso8601 import date_string
from app.modules.ipd_orders.entity.ipd_orders_entity import (
    DOSE_UNITS, FREQUENCIES, INSTRUCTION_TYPES, PRIORITIES, ROUTES)


def _each(test):
    return lambda value: all(test(v) for v in (value if isinstance(value, list) else [value]))


CHECK_FIELDS = {"medicineId": Field(*uuid_value("medicineId"))}
MEDICATION_FIELDS = {
    "medicineId": Field(*uuid_value("medicineId")),
    "doseAmount": Field(*number("doseAmount", 0.001, 100000, 3)),
    "doseUnit": Field(*one_of("doseUnit", DOSE_UNITS)),
    "route": Field(*one_of("route", ROUTES)),
    "frequency": Field(*one_of("frequency", FREQUENCIES)),
    "durationDays": Field(*integer("durationDays", 1, 90), optional=True),
    "prnIndication": Field(*string("prnIndication", 200, 3)),
    "indication": Field(*string("indication", 200), optional=True),
    "instructions": Field(*string("instructions", 500), optional=True),
    "priority": Field(*one_of("priority", PRIORITIES), optional=True),
    "startAt": Field(*date_string("startAt"), optional=True),
    "overrideReason": Field(*string("overrideReason", 500), optional=True),
    "aiDraftId": Field(*uuid_value("aiDraftId"), optional=True),
}
INSTRUCTION_FIELDS = {
    "orderType": Field(*one_of("orderType", INSTRUCTION_TYPES)),
    "instruction": Field(*string("instruction", 1000, 3)),
    "priority": Field(*one_of("priority", PRIORITIES), optional=True),
    "aiDraftId": Field(*uuid_value("aiDraftId"), optional=True),
}
REASON_FIELDS = {"reason": Field(*string("reason", 500, 3))}
LAB_FIELDS = {
    "testIds": Field(
        (_each(lambda v: isinstance(v, str) and len(v) <= 60),
         "each value in testIds must be shorter than or equal to 60 characters"),
        (_each(lambda v: isinstance(v, str)), "each value in testIds must be a string"),
        (lambda v: isinstance(v, list) and len(v) <= 20,
         "testIds must contain no more than 20 elements"),
        (lambda v: isinstance(v, list) and len(v) >= 1,
         "testIds must contain at least 1 elements"),
        (lambda v: isinstance(v, list), "testIds must be an array")),
    "priority": Field(*one_of("priority", PRIORITIES), optional=True),
    "clinicalInfo": Field(*string("clinicalInfo", 1000), optional=True),
}

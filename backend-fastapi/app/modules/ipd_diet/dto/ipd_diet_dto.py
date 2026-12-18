"""Request validation schemas for diet and nutrition."""

import re

from app.core.dto import Field, integer, one_of, string, uuid_value
from app.core.iso8601 import date_string
from app.modules.ipd_diet.entity.ipd_diet_entity import LIMITS, MEALS


def _text(key: str, maximum: int, minimum: int = 0, optional: bool = False) -> Field:
    return Field(*string(key, maximum, minimum), optional=optional)


def _whole(key: str, low: int, high: int) -> Field:
    return Field(*integer(key, low, high), optional=True)


TYPE = {
    "id": Field(*uuid_value("id"), optional=True),
    "code": _text("code", 32, 2),
    "name": _text("name", 80, 1),
    "description": _text("description", 300, optional=True),
}
ORDER_FIELDS = {
    "route": Field(*one_of("route", ("Oral", "Tube", "NBM"))),
    "dietCode": _text("dietCode", 32, optional=True),
    "consistency": Field(*one_of("consistency", ("Regular", "Soft", "Minced", "Pureed",
                                                 "Liquid")), optional=True),
    **{key: _whole(key, *limits) for key, limits in LIMITS.items()},
    "restrictions": _text("restrictions", 500, optional=True),
    "instructions": _text("instructions", 1000, optional=True),
    "nbmReason": _text("nbmReason", 300, optional=True),
    "nbmUntil": Field(*date_string("nbmUntil"), optional=True),
}
STOP = {"reason": _text("reason", 300, 3)}
MEAL = {
    "mealDate": Field((lambda v: isinstance(v, str)
                       and bool(re.fullmatch(r"\d{4}-\d{2}-\d{2}", v, re.ASCII)),
                       "mealDate must be a date (YYYY-MM-DD)")),
    "meal": Field(*one_of("meal", MEALS)),
    "outcome": Field(*one_of("outcome", ("All", "Most", "Half", "Little", "Refused", "Withheld",
                                         "Missed"))),
    "note": _text("note", 300, optional=True),
}
LIST_QUERY = {"all": Field(optional=True)}
SLIP_QUERY = {
    "wardId": Field(*uuid_value("wardId"), optional=True),
    "meal": Field(*one_of("meal", MEALS), optional=True),
}

"""Request validation schemas for infection control."""

import re

from app.core.dto import Field, integer, string, uuid_value
from app.modules.ipd_infection.entity.ipd_infection_entity import INFECTION_TYPES, PRECAUTIONS


def _text(key: str, maximum: int) -> Field:
    return Field(*string(key, maximum), optional=True)


def _reason(maximum: int) -> Field:
    return Field(string("reason", maximum)[0],
                 (lambda v: isinstance(v, str), "Reason must be text."))


def _one_of(values: tuple, message: str) -> Field:
    return Field((lambda v: v in values, message))


def _date(message: str, optional: bool = False) -> Field:
    return Field((lambda v: isinstance(v, str)
                  and bool(re.fullmatch(r"\d{4}-\d{2}-\d{2}", v, re.ASCII)), message),
                 optional=optional)


def _listed(label: str, values) -> Field:
    return _one_of(tuple(values), f"{label} must be one of: {', '.join(values)}.")


START = {
    "precaution": _listed("Precaution", PRECAUTIONS),
    "organism": _text("organism", 120),
    "reason": _reason(500),
}
END = {"reason": _reason(300)}
CASE = {
    "infectionType": _listed("Infection type", INFECTION_TYPES),
    "otherType": _text("otherType", 120),
    "organism": _text("organism", 120),
    "onsetDate": _date("Onset must be a date (YYYY-MM-DD)."),
    "notes": _text("notes", 1000),
}
REVIEWED = {
    "status": _one_of(("Confirmed", "Ruled out"),
                      "A case is reviewed as Confirmed or Ruled out."),
    "note": _text("note", 500),
}
REPORT_QUERY = {
    "from": _date("Use dates as YYYY-MM-DD", optional=True),
    "to": _date("Use dates as YYYY-MM-DD", optional=True),
    "branchId": Field(*uuid_value("branchId"), optional=True),
    "windowDays": Field(*integer("windowDays", 7, 90), optional=True),
    "minCases": Field(*integer("minCases", 2, 10), optional=True),
}
LIST_QUERY = {"branchId": Field(*uuid_value("branchId"), optional=True)}

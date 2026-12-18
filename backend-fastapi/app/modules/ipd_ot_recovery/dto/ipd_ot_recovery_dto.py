"""Request and query validation schemas for the recovery room."""

from app.core.dto import Field, integer, number, one_of, string, uuid_value
from app.core.iso8601 import date_string
from app.modules.ipd_ot_recovery.entity.ipd_ot_recovery_entity import DESTINATIONS, RANGES, SCORE_KEYS, STATUSES


def _text(key: str, maximum: int) -> Field:
    return Field(*string(key, maximum), optional=True)


def _date(key: str) -> Field:
    return Field(*date_string(key), optional=True)


RECEIVE = {"arrivedAt": _date("arrivedAt"), "arrivalNote": _text("arrivalNote", 1000)}
OBSERVE = {
    "recordedAt": _date("recordedAt"),
    **{key: Field(*integer(key, *limits), optional=True) for key, limits in RANGES.items()
       if key != "painScore"},
    "temperature": Field(*number("temperature", 80, 115, decimals=1), optional=True),
    "painScore": Field(*integer("painScore", *RANGES["painScore"]), optional=True),
    "nausea": Field((lambda v: isinstance(v, bool), "nausea must be a boolean value"),
                    optional=True),
    **{key: Field(*integer(key, 0, 2)) for key in SCORE_KEYS},
    "notes": _text("notes", 1000),
}
DISCHARGE = {
    "destination": Field(*one_of("destination", DESTINATIONS)),
    "handoverNote": _text("handoverNote", 2000),
    "overrideReason": _text("overrideReason", 1000),
}
BOARD = {
    "branchId": Field(*uuid_value("branchId"), optional=True),
    "status": Field(*one_of("status", STATUSES), optional=True),
}

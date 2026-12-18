"""Request validation schemas for IPD nursing."""

from app.core.dto import Field, integer, one_of, string, uuid_value
from app.core.iso8601 import date_string
from app.modules.ipd_nursing.entity.ipd_nursing_entity import INTAKE_TYPES, OUTPUT_TYPES


def _text(key: str, maximum: int, minimum: int = 0, optional: bool = False) -> Field:
    return Field(*string(key, maximum, minimum), optional=optional)


def _day(value) -> bool:
    return isinstance(value, str) and len(value) == 10 and value[4] == value[7] == "-" and all(
        c in "0123456789" for c in value[:4] + value[5:7] + value[8:])


REVIEW_DUE = Field(
    (_day, "reviewDue must match /^\\d{4}-\\d{2}-\\d{2}$/ regular expression"), optional=True)

IO_FIELDS = {
    "kind": Field(*one_of("kind", ("Intake", "Output"))),
    "type": Field(*one_of("type", INTAKE_TYPES + OUTPUT_TYPES)),
    "amountMl": Field(*integer("amountMl", 1, 5000)),
    "recordedAt": Field(*date_string("recordedAt"), optional=True),
    "note": _text("note", 200, optional=True),
}
CREATE_PLAN_FIELDS = {
    "problem": _text("problem", 200, 3), "goal": _text("goal", 300, 3),
    "interventions": _text("interventions", 4000, 3), "reviewDue": REVIEW_DUE,
}
UPDATE_PLAN_FIELDS = {
    "problem": _text("problem", 200, 3, True), "goal": _text("goal", 300, 3, True),
    "interventions": _text("interventions", 4000, 3, True), "reviewDue": REVIEW_DUE,
}
RESOLVE_FIELDS = {"resolutionNote": _text("resolutionNote", 300, optional=True)}
HANDOVER_FIELDS = {
    "situation": _text("situation", 3000, 3),
    "background": _text("background", 3000, optional=True),
    "assessment": _text("assessment", 3000, optional=True),
    "recommendation": _text("recommendation", 3000, optional=True),
    "aiDraftId": Field(*uuid_value("aiDraftId"), optional=True),
}

"""Request validation schemas for IPD discharge."""

import re

from app.core.dto import Field, object_list, one_of, string, uuid_value
from app.modules.ipd_discharge.entity.ipd_discharge_entity import CONDITIONS

MEDICINE = {key: Field(*string(key, size)) for key, size in (
    ("name", 200), ("dose", 60), ("route", 40), ("frequency", 60), ("duration", 60),
    ("instructions", 300))}


def _text(key: str, size: int) -> Field:
    return Field(*string(key, size), optional=True)


SUMMARY = {
    "finalDiagnosis": _text("finalDiagnosis", 2000),
    "hospitalCourse": _text("hospitalCourse", 8000),
    "proceduresDone": _text("proceduresDone", 4000),
    "conditionAtDischarge": Field(*one_of("conditionAtDischarge", CONDITIONS), optional=True),
    "dischargeMedications": Field(*object_list("dischargeMedications", 40), optional=True,
                                  items=MEDICINE),
    "followUp": _text("followUp", 2000),
    "instructions": _text("instructions", 4000),
    "redFlags": _text("redFlags", 2000),
    "aiDraftId": Field(*uuid_value("aiDraftId"), optional=True),
}
ADDENDUM = {"text": Field(*string("text", 4000, 3))}


def _matches(pattern: str, message: str) -> Field:
    return Field((lambda v: isinstance(v, str) and bool(re.fullmatch(pattern, v, re.ASCII)),
                  message))


BOOKING = {
    "appointmentDate": _matches(r"\d{4}-\d{2}-\d{2}", "Use a date as YYYY-MM-DD"),
    "startTime": _matches(r"([01]\d|2[0-3]):[0-5]\d", "Use a time as HH:mm"),
    "doctorId": Field(*uuid_value("doctorId"), optional=True),
    "departmentId": Field(*uuid_value("departmentId"), optional=True),
    "reason": _text("reason", 300),
}

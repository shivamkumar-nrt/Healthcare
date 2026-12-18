"""Request validation for prescription templates."""

from app.core.dto import Field, boolean, object_list, string, uuid_value


def _text(key: str, maximum: int) -> Field:
    return Field(*string(key, maximum), optional=True)


def _required_text(key: str, maximum: int) -> Field:
    longest, is_string = string(key, maximum)
    not_empty = (lambda v: v is not None and v != "", f"{key} should not be empty")
    return Field(longest, not_empty, is_string)


ITEM = {
    "medication": _required_text("medication", 200),
    "medicineId": Field(*uuid_value("medicineId"), optional=True),
    "type": _text("type", 50),
    "dosage": _text("dosage", 120),
    "frequency": _text("frequency", 120),
    "timing": _text("timing", 60),
    "duration": _text("duration", 120),
    "startFrom": _text("startFrom", 60),
    "instructions": _text("instructions", 1000),
}
DIAGNOSIS = {
    "code": Field(*string("code", 50)),
    "description": Field(*string("description", 1000)),
}
_at_most, _is_array, _nested = object_list("items", 50)
_at_least = (lambda v: isinstance(v, list) and len(v) >= 1,
             "items must contain at least 1 elements")
TEMPLATE = {
    "name": _required_text("name", 120),
    "items": Field(_at_most, _at_least, _is_array, _nested, items=ITEM),
    "diagnoses": Field(*object_list("diagnoses", 50), items=DIAGNOSIS),
    "generalInstructions": _text("generalInstructions", 2000),
    "doctorId": Field(*uuid_value("doctorId"), optional=True),
    "isActive": Field(*boolean("isActive"), optional=True),
}

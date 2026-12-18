"""Request validation schemas for diagnosis gradings."""

from app.core import dto
from app.modules.diagnosis_grading.entity.diagnosis_grading_entity import KINDS


def _length(key: str, maximum: int) -> tuple:
    """@Length(1, maximum) above @IsString: one message, picked by the value."""
    def too_short(v):
        return not v or (isinstance(v, (str, list)) and len(v) < 1)

    def too_long(v):
        return isinstance(v, (str, list)) and len(v) > maximum

    return (
        (lambda v: not too_short(v), f"{key} must be longer than or equal to 1 characters"),
        (lambda v: too_short(v) or not too_long(v),
         f"{key} must be shorter than or equal to {maximum} characters"),
        (lambda v: isinstance(v, str) or too_short(v) or too_long(v),
         f"{key} must be longer than or equal to 1 and shorter than or equal to {maximum}"
         " characters"),
        (lambda v: isinstance(v, str), f"{key} must be a string"),
    )


def _nested_list(key: str, items: dict) -> dto.Field:
    return dto.Field(
        (lambda v: isinstance(v, list), f"{key} must be an array"),
        (lambda v: v is None or isinstance(v, (list, dict)),
         f"each value in nested property {key} must be either object or array"),
        items=items,
    )


SCORE = {
    "kind": dto.Field(*dto.one_of("kind", KINDS)),
    "field": dto.Field(*_length("field", 160)),
    "value": dto.Field(*dto.integer("value", 0, 10)),
}
DIAGNOSIS = {
    "diagnosisDescription": dto.Field(*_length("diagnosisDescription", 255)),
    "diagnosisCode": dto.Field(*_length("diagnosisCode", 20), optional=True),
    "category": dto.Field(*_length("category", 80), optional=True),
    "severeByDefinition": dto.Field(*dto.boolean("severeByDefinition"), optional=True),
    "scores": _nested_list("scores", SCORE),
}
SAVE = {"diagnoses": _nested_list("diagnoses", DIAGNOSIS)}

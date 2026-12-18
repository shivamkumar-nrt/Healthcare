"""IPD clinical request validation schemas."""

from app.core.dto import Field, boolean, integer, number, one_of, string, uuid_value
from app.modules.ipd_clinical.entity.ipd_clinical_entity import (
    ADMINISTER_STATUSES, CATEGORIES, CONSCIOUSNESS, GLUCOSE_TYPES, REASON_CODES)


def _int(key: str, low: int, high: int) -> Field:
    return Field(*integer(key, low, high), optional=True)


def _decimal(key: str, low: int, high: int) -> Field:
    return Field(*number(key, low, high, 1), optional=True)


VITAL_FIELDS = {
    "systolic": _int("systolic", 40, 300), "diastolic": _int("diastolic", 20, 200),
    "pulse": _int("pulse", 20, 250), "temperature": _decimal("temperature", 80, 115),
    "spo2": _int("spo2", 0, 100), "respiratoryRate": _int("respiratoryRate", 0, 80),
    "painScore": _int("painScore", 0, 10), "weightKg": _decimal("weightKg", 0, 400),
    "bloodSugar": _decimal("bloodSugar", 0, 999),
    "notes": Field(*string("notes", 1000), optional=True),
    "consciousness": Field(*one_of("consciousness", CONSCIOUSNESS), optional=True),
    "onOxygen": Field(*boolean("onOxygen"), optional=True),
    "oxygenFlowLpm": _decimal("oxygenFlowLpm", 0, 60),
    "glucoseType": Field(*one_of("glucoseType", GLUCOSE_TYPES), optional=True),
}
ADMINISTER_FIELDS = {
    "status": Field(*one_of("status", ADMINISTER_STATUSES)),
    "notes": Field(*string("notes", 500), optional=True),
    "reasonCode": Field(*one_of("reasonCode", REASON_CODES), optional=True),
}
NOTE_FIELDS = {
    "category": Field(*one_of("category", CATEGORIES)),
    "priority": Field(*one_of("priority", ("Normal", "High")), optional=True),
    "note": Field(*string("note", 2000)),
    "aiDraftId": Field(*uuid_value("aiDraftId"), optional=True),
}

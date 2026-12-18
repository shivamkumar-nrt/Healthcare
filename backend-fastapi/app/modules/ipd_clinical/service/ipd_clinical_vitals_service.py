"""Port of ipd-vitals.ts: what makes a set of vitals, and the NEWS2 early warning score."""

import math
from datetime import datetime, timedelta

from app.modules.ipd_clinical.entity.ipd_clinical_entity import (  # noqa: F401
    ADVICE as _ADVICE, CONSCIOUSNESS, GLUCOSE_TYPES, MEASUREMENTS as _MEASUREMENTS)


def record_problem(values: dict) -> str | None:
    """Why a set of vitals cannot be saved, or None when it can."""
    systolic, diastolic = values.get("systolic"), values.get("diastolic")
    if (systolic is None) != (diastolic is None):
        return "Enter both blood pressure numbers, or leave both empty."
    if systolic is not None and diastolic >= systolic:
        return "Diastolic pressure must be lower than systolic."
    if any(values.get(k) is not None and values.get(k) != "" for k in _MEASUREMENTS):
        return None
    return "Record at least one vital sign."


def format_bp(systolic, diastolic) -> str | None:
    return None if systolic is None or diastolic is None else f"{systolic}/{diastolic}"


def _band_of(value, steps: tuple, above: int):
    """The score of the first (upper limit, score) step the value is within."""
    if value is None:
        return None
    return next((score for limit, score in steps if value <= limit), above)


def compute_news(respiratory_rate=None, spo2=None, on_oxygen=None, systolic=None, pulse=None,
                 consciousness=None, temperature_f=None) -> dict:
    """NEWS2 scale 1. A measurement not taken scores nothing and is named in `missing`."""
    celsius = None if temperature_f is None else math.floor(
        (float(temperature_f) - 32) * (5 / 9) * 10 + 0.5) / 10
    parts = (
        ("respiratory rate",
         _band_of(respiratory_rate, ((8, 3), (11, 1), (20, 0), (24, 2)), 3)),
        ("oxygen saturation", _band_of(spo2, ((91, 3), (93, 2), (95, 1)), 0)),
        ("systolic pressure", _band_of(systolic, ((90, 3), (100, 2), (110, 1), (219, 0)), 3)),
        ("pulse", _band_of(pulse, ((40, 3), (50, 1), (90, 0), (110, 1), (130, 2)), 3)),
        ("temperature", _band_of(celsius, ((35.0, 3), (36.0, 1), (38.0, 0), (39.0, 1)), 2)),
        ("consciousness",
         None if consciousness is None else 0 if consciousness == "Alert" else 3),
    )
    scores = [value for _, value in parts if value is not None]
    score = sum(scores) + (2 if on_oxygen else 0)
    red = 3 in scores
    band = "High" if score >= 7 else "Medium" if score >= 5 else "Low-medium" if red else "Low"
    return {"score": score, "band": band,
            "missing": [name for name, value in parts if value is None],
            "redParameter": red, "advice": _ADVICE[band]}


def default_interval_minutes(score, band) -> int:
    if score is None:
        return 240
    if score >= 7:
        return 30
    if score >= 5 or band == "Medium":
        return 60
    if band == "Low-medium" or score >= 1:
        return 120
    return 240


def due_at(last_recorded_at: datetime | None, score, band, every_minutes) -> datetime | None:
    """When vitals are next due; None when there are none on record (due now)."""
    if not last_recorded_at:
        return None
    minutes = every_minutes if every_minutes is not None else default_interval_minutes(score, band)
    return last_recorded_at + timedelta(minutes=minutes)

"""Refill run-out maths (pharmacy.refill.ts): when a dispensed supply ends and whether a repeat is allowed."""

import math
import re
from datetime import date, timedelta

from app.core.pharmacy_core2 import js

_AI = re.ASCII | re.IGNORECASE
_FREQUENCY_WORDS = tuple((re.compile(pattern, _AI), per_day, label) for pattern, per_day, label in (
    (r"\balternate\s*day|\beod\b|every\s*other\s*day", 0.5, "alternate days"),
    (r"\bweekly\b|once\s*a\s*week", 1 / 7, "weekly"),
    (r"\b(q4h)\b", 6, "every 4 hours"), (r"\b(q6h)\b", 4, "every 6 hours"),
    (r"\b(q8h)\b", 3, "every 8 hours"), (r"\b(q12h)\b", 2, "every 12 hours"),
    (r"\b(qds|qid|four\s*times)\b", 4, "four times daily"),
    (r"\b(tds|tid|thrice\s*(a\s*)?(daily|day)|three\s*times)\b", 3, "three times daily"),
    (r"\b(bd|bid|twice\s*(a\s*)?(daily|day)|b\.?i\.?d)\b", 2, "twice daily"),
    (r"\b(od|once\s*(a\s*)?day|daily|hs|nocte|mane)\b", 1, "once daily")))
_AS_NEEDED = re.compile(r"\b(sos|prn|as\s*(and\s*when\s*)?(needed|required)|when\s*required)\b", _AI)
_SLOT = r"(\d+(?:\.\d+)?(?:/\d+)?)"
_SLOTS = re.compile(r"(?<![\d./])" + _SLOT + r"\s*-\s*" + _SLOT + r"\s*-\s*" + _SLOT
                    + r"(?:\s*-\s*" + _SLOT + r")?", re.ASCII)
_TIMES = re.compile(r"(\d+(?:\.\d+)?)\s*(?:times|x)\s*(?:a\s*|per\s*)?day", _AI)
_UNITS = re.compile(r"(\d+(?:\.\d+)?)\s*(tab|cap|ml|unit|puff|drop|sachet)", _AI)


def _slot_amount(value: str) -> float:
    top, _, bottom = value.partition("/")
    return float(top) / float(bottom) if bottom else float(top)


def parse_units_per_dose(dosage) -> float | None:
    match = _UNITS.search(str(dosage if dosage is not None else ""))
    if not match:
        return None
    value = float(match[1])
    return value if value > 0 else None


def parse_dose_instruction(frequency, dosage=None) -> dict:
    text = f"{frequency or ''} {dosage or ''}".strip()
    if not text:
        return {"dosesPerDay": None, "unitsPerDose": 1,
                "interpretation": "no dosing instruction recorded", "asNeeded": False}
    if _AS_NEEDED.search(text):
        return {"dosesPerDay": None, "unitsPerDose": 1,
                "interpretation": "as needed — no predictable run-out", "asNeeded": True}
    units = parse_units_per_dose(dosage) or 1
    slots = _SLOTS.search(text)
    if slots:
        doses = [_slot_amount(v) for v in slots.groups() if v is not None]
        total = sum(doses)
        if total > 0:
            return {"dosesPerDay": total, "unitsPerDose": 1, "asNeeded": False,
                    "interpretation": f"{'-'.join(js(d) for d in doses)} = {js(total)}"
                                      " unit(s) a day"}
    for pattern, per_day, label in _FREQUENCY_WORDS:
        if pattern.search(text):
            return {"dosesPerDay": per_day, "unitsPerDose": units, "asNeeded": False,
                    "interpretation": label + (f", {js(units)} per dose" if units != 1 else "")}
    times = _TIMES.search(text)
    if times:
        per_day = float(times[1])
        if per_day > 0:
            return {"dosesPerDay": per_day, "unitsPerDose": units, "asNeeded": False,
                    "interpretation": f"{js(per_day)} time(s) a day"}
    return {"dosesPerDay": None, "unitsPerDose": units, "asNeeded": False,
            "interpretation": f'could not read "{text.strip()}"'}


def add_days(iso: str, days: int) -> str:
    return (date.fromisoformat(str(iso)[:10]) + timedelta(days=days)).isoformat()


def days_between(start: str, end: str) -> int:
    return (date.fromisoformat(str(end)[:10]) - date.fromisoformat(str(start)[:10])).days


def estimate_run_out(dispensed_qty, frequency, dosage, dispensed_on: str) -> dict:
    parsed = parse_dose_instruction(frequency, dosage)
    qty = float(dispensed_qty or 0)
    if not parsed["dosesPerDay"] or qty <= 0:
        return {"runOutDate": None, "daysSupplied": None, "interpretation": parsed["interpretation"]}
    per_day = parsed["dosesPerDay"] * parsed["unitsPerDose"]
    if per_day <= 0:
        return {"runOutDate": None, "daysSupplied": None, "interpretation": parsed["interpretation"]}
    days = math.floor(qty / per_day)
    return {"runOutDate": add_days(dispensed_on, days), "daysSupplied": days,
            "interpretation": f"{js(qty)} ÷ {js(per_day)}/day ({parsed['interpretation']})"
                              f" = {days} day(s)"}


def assess_refill(run_out_date, today: str, remind_days_before: float, authorised, used: int,
                  valid_until=None) -> dict:
    until = None if run_out_date is None else days_between(today, run_out_date)
    due = until is not None and until <= remind_days_before

    def refused(reason):
        return {"isDue": due, "daysUntilRunOut": until, "allowed": False,
                "blockedReason": reason, "requiresReviewAppointment": True}

    if valid_until and today > valid_until:
        return refused(f"Repeat authorisation lapsed on {valid_until}.")
    if authorised is None:
        return refused("The repeat instruction could not be read, so no refill is authorised.")
    if used >= authorised:
        return refused("This prescription was not marked refillable." if authorised == 0
                       else f"All {authorised} authorised refill(s) have been used.")
    return {"isDue": due, "daysUntilRunOut": until, "allowed": True, "blockedReason": None,
            "requiresReviewAppointment": False}


def count_refills_used(events: list, prescribed_qty) -> int:
    if not events:
        return 0
    by_date = max(0, len({e["dispensedOn"] for e in events}) - 1)
    prescribed = float(prescribed_qty) if prescribed_qty is not None else float("nan")
    if not math.isfinite(prescribed) or prescribed <= 0:
        return by_date
    total = sum(max(0, e["quantity"]) for e in events)
    return min(by_date, max(0, math.ceil(total / prescribed) - 1))


def parse_refill_authorisation(refills) -> tuple[int | None, str | None]:
    text = str(refills if refills is not None else "").strip()
    if not text:
        return 0, None
    if re.search(r"\b(nil|none|no|0)\b", text, _AI):
        return 0, None
    until = re.search(r"(\d{4}-\d{2}-\d{2})", text, re.ASCII)
    count = re.search(r"(?:x\s*)?(\d+)\s*(?:times?|refills?)?", text, _AI)
    return (int(count[1]) if count else None), (until[1] if until else None)


def resolve_refill_authorisation(count, valid_until, refills) -> tuple[int | None, str | None]:
    if count is not None:
        return max(0, int(count)), (str(valid_until).strip() or None) if valid_until else None
    if valid_until and str(valid_until).strip():
        return parse_refill_authorisation(refills)[0], str(valid_until).strip()
    return parse_refill_authorisation(refills)

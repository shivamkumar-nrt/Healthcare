"""UpsertAppointmentPrescriptionDto and the conversions the ValidationPipe makes first
(@Type(() => Number) and @Type(() => String) on lists)."""

import copy
import math
import re

from app.core.dto import (Field, check, enum_of, integer, string, uuid_value)
from app.common.filters.errors import ApiError
from app.modules.appointments.dto.appointments_dto import date_string
from app.modules.appointments.dto.appointments_write_dto import _to_number
ENTRY_MODES = ("manual", "smart", "ai")
STATUSES = ("not_started", "drafted", "prescribed", "dispensed")
FREQUENCIES = ("daily", "weekly", "monthly")
_TIME = re.compile(r"([01]\d|2[0-3]):([0-5]\d)", re.ASCII)


def _optional(*rules, **kwargs) -> Field:
    return Field(*rules, optional=True, **kwargs)


def _text(key: str, maximum: int) -> Field:
    return _optional(*string(key, maximum))


def _named(key: str, maximum: int) -> Field:
    """@IsString @IsNotEmpty @MaxLength."""
    rules = list(string(key, maximum))
    rules.insert(1, (lambda v: v is not None and v != "", f"{key} should not be empty"))
    return Field(*rules)


def _list(key: str) -> Field:
    return _optional((lambda v: isinstance(v, list), f"{key} must be an array"))


def _objects(key: str, items: dict, maximum: int | None = None, optional: bool = True) -> Field:
    rules = []
    if maximum is not None:
        rules.append((lambda v: isinstance(v, list) and len(v) <= maximum,
                      f"{key} must contain no more than {maximum} elements"))
    rules += [(lambda v: isinstance(v, list), f"{key} must be an array"),
              (lambda v: v is None or isinstance(v, (list, dict)),
               f"each value in nested property {key} must be either object or array")]
    return Field(*rules, optional=optional, items=items)


def _time(key: str) -> Field:
    return _optional(
        (lambda v: isinstance(v, str) and bool(_TIME.fullmatch(v)),
         f"{key} must be in HH:mm format."),
        (lambda v: isinstance(v, str), f"{key} must be a string"))


def _refills() -> dict:
    return {"refillCount": _optional(*integer("refillCount", 0, 24)),
            "refillValidUntil": _optional(*date_string("refillValidUntil"))}


_COMMON = {
    "type": _text("type", 80), "dosage": _text("dosage", 120), "frequency": _text("frequency", 120),
    "route": _text("route", 80), "duration": _text("duration", 120),
}
ITEM = {
    "id": _optional(*uuid_value("id")),
    "medication": _named("medication", 200),
    "medicineId": _optional(*uuid_value("medicineId")),
    **_COMMON,
    "timing": _text("timing", 60), "startFrom": _text("startFrom", 60),
    "instructions": _text("instructions", 500), "quantity": _text("quantity", 80),
    "refills": _text("refills", 80), **_refills(), "rawText": _text("rawText", 1000),
}
SUGGESTION = {
    "medication": _named("medication", 200), **_COMMON,
    "instructions": _text("instructions", 500), "quantity": _text("quantity", 80),
    "refills": _text("refills", 80), **_refills(), "rawText": _text("rawText", 1000),
    "timing": _text("timing", 120), "startFrom": _text("startFrom", 60),
}
AI_STATE = {
    "transcript": _list("transcript"),
    "suggestions": _objects("suggestions", SUGGESTION),
    "reportReady": _optional((lambda v: isinstance(v, bool), "reportReady must be a boolean value")),
    "reportProgress": _optional(*integer("reportProgress", 0, 100)),
    "reportStep": _text("reportStep", 500),
    "aiReportSections": Field(optional=True), "reportPayload": Field(optional=True),
    "requestDebug": Field(optional=True), "recording": Field(optional=True),
}
EXERCISE = {"activity": _named("activity", 160), "detail": _text("detail", 500)}
ADVISED = {
    "procedureId": _optional(*uuid_value("procedureId")),
    "name": _named("name", 255),
    "instruction": _text("instruction", 2000),
    "date": _optional(*date_string("date")),
}
PRESCRIPTION = {
    "entryMode": _optional(*enum_of("entryMode", ENTRY_MODES)),
    "status": _optional(*enum_of("status", STATUSES)),
    "diagnosis": _list("diagnosis"),
    "additionalNotes": _text("additionalNotes", 4000),
    "items": _objects("items", ITEM, optional=False),
    "dietInclude": _list("dietInclude"), "dietAvoid": _list("dietAvoid"),
    "dietNotes": _text("dietNotes", 2000),
    "exercises": _objects("exercises", EXERCISE),
    "followUpDate": _optional(*date_string("followUpDate")),
    "followUpTime": _time("followUpTime"),
    "followUpCount": _optional(*integer("followUpCount", 1, 52)),
    "followUpFrequency": _optional(
        (lambda v: v in FREQUENCIES,
         f"followUpFrequency must be one of the following values: {', '.join(FREQUENCIES)}")),
    "followUpTests": _list("followUpTests"), "followUpMonitoring": _list("followUpMonitoring"),
    "plannedProcedures": _list("plannedProcedures"),
    "procedureInstructions": _text("procedureInstructions", 4000),
    "advisedProcedures": _objects("advisedProcedures", ADVISED, 50),
    "advice": _text("advice", 4000), "generalInstructions": _text("generalInstructions", 4000),
    "precautions": _list("precautions"), "redFlags": _list("redFlags"),
    "aiState": _optional((lambda v: isinstance(v, (dict, list)),
                          "nested property aiState must be either object or array"),
                         items=AI_STATE),
}
_STRING_LISTS = ("diagnosis", "dietInclude", "dietAvoid", "followUpTests", "followUpMonitoring",
                 "plannedProcedures", "precautions", "redFlags")


def js_string(value):
    """String(value) as class-transformer applies it to each element of a list."""
    if value is None:
        return None
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, float):
        if math.isfinite(value) and value.is_integer() and abs(value) < 1e21:
            return str(int(value))
        return repr(value)
    if isinstance(value, list):
        return ",".join("" if v is None else str(js_string(v)) for v in value)
    if isinstance(value, dict):
        return "[object Object]"
    return str(value)


def _numbers(target: dict, keys: tuple) -> None:
    for key in keys:
        if key in target:
            number = _to_number(target[key])
            if isinstance(number, float) and number.is_integer():
                number = int(number)
            target[key] = number


def _convert(body: dict) -> dict:
    body = copy.deepcopy(body)
    _numbers(body, ("followUpCount",))
    for key in _STRING_LISTS:
        if isinstance(body.get(key), list):
            body[key] = [js_string(v) for v in body[key]]
    if isinstance(body.get("items"), list):
        for item in body["items"]:
            if isinstance(item, dict):
                _numbers(item, ("refillCount",))
    state = body.get("aiState")
    if isinstance(state, dict):
        _numbers(state, ("reportProgress",))
        if isinstance(state.get("transcript"), list):
            state["transcript"] = [js_string(v) for v in state["transcript"]]
        if isinstance(state.get("suggestions"), list):
            for item in state["suggestions"]:
                if isinstance(item, dict):
                    _numbers(item, ("refillCount",))
    return body


def validate(body) -> dict:
    if not isinstance(body, dict):
        return check(body, PRESCRIPTION)
    return check(_convert(body), PRESCRIPTION)


def trimmed_list(values) -> list[str]:
    """normalizeStringList: a null element is a TypeError there."""
    out = []
    for value in values or []:
        if value is None:
            raise ApiError(500, "Internal server error")
        text = value.strip()
        if text:
            out.append(text)
    return out

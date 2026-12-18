"""The journey request DTOs. Rules are in class-validator's order: decorators bottom-up."""

import re
from datetime import UTC, datetime

from app.core.dto import (
    Field,
    boolean,
    integer,
    number,
    object_list,
    one_of,
    string,
    string_list,
    uuid_value,
)

LEDGER_SECTIONS = ("consultations", "proceduresAndPackages", "pharmacy")
CHANNELS = ("WHATSAPP", "SMS", "EMAIL", "CALL", "IN_APP")
PAYMENT_MODES = ("UPI", "Card", "Cash")

# validator.js isISO8601, which @IsDateString uses.
_ISO = re.compile(
    r"([+-]?\d{4}(?!\d{2}\b))((-?)((0[1-9]|1[0-2])(\3([12]\d|0[1-9]|3[01]))?"
    r"|W([0-4]\d|5[0-2])(-?[1-7])?|(00[1-9]|0[1-9]\d|[12]\d{2}|3([0-5]\d|6[1-6])))"
    r"([T\s]((([01]\d|2[0-3])((:?)[0-5]\d)?|24:?00)([.,]\d+(?!:))?)?"
    r"(\17[0-5]\d([.,]\d+)?)?([zZ]|([+-])([01]\d|2[0-3]):?([0-5]\d)?)?)?)?")


def parse_date(value: str) -> datetime:
    """`new Date(text)`: a bare date is UTC, a zoneless time is local. Unreadable is a 500."""
    parsed = datetime.fromisoformat(value)
    if len(value) <= 10:
        return parsed.replace(tzinfo=UTC)
    return parsed if parsed.tzinfo else parsed.astimezone()


def _date(key: str) -> Field:
    return Field((lambda v: isinstance(v, str) and _ISO.fullmatch(v) is not None,
                  f"{key} must be a valid ISO 8601 date string"), optional=True)


def _text(key: str) -> Field:
    return Field((lambda v: isinstance(v, str), f"{key} must be a string"), optional=True)


def _short(key: str, high: int) -> Field:
    return Field(*string(key, high, 1), optional=True)


CONSENT = {
    "whatsappConsent": Field(*boolean("whatsappConsent")),
    "promotionalConsent": Field(*boolean("promotionalConsent")),
    "preferredChannel": Field(*one_of("preferredChannel", ("WHATSAPP", "SMS", "CALL", "EMAIL"))),
    "preferredLanguage": Field(*string("preferredLanguage", 10, 2)),
}

COMMUNICATION = {
    "channel": Field(*one_of("channel", CHANNELS)),
    "direction": Field(*one_of("direction", ("INBOUND", "OUTBOUND"))),
    "purpose": Field(*one_of("purpose", ("CLINICAL", "PROMOTIONAL")), optional=True),
    "title": Field(*string("title", 200, 1)),
    "body": _text("body"),
    "templateKey": _short("templateKey", 120),
    "conversionTag": _short("conversionTag", 60),
    "conversionAppointmentId": Field(*uuid_value("conversionAppointmentId"), optional=True),
    "callLogId": Field(*uuid_value("callLogId"), optional=True),
    "occurredAt": _date("occurredAt"),
}

ESCALATION = {
    "stage": Field(*one_of("stage", ("AGENT", "DOCTOR", "OUTCOME"))),
    "note": _text("note"),
    "occurredAt": _date("occurredAt"),
}

ASSESSMENT = {
    "diagnosisName": Field(*string("diagnosisName", 200, 1)),
    "diagnosisCode": _short("diagnosisCode", 20),
    "severityTier": Field(*one_of("severityTier", ("MILD", "MODERATE", "SEVERE"))),
    "grade": Field(*number("grade", 0, 100, None), optional=True),
    "gradeScale": _short("gradeScale", 40),
    "status": Field(*one_of("status", ("ACTIVE", "RESOLVED")), optional=True),
    "appointmentId": Field(*uuid_value("appointmentId"), optional=True),
    "notes": _text("notes"),
    "assessedAt": _date("assessedAt"),
}

_ITEM_NUMBERS = ("sessions", "rate", "intervalWeeks", "intervalDays")

ITEM = {
    "procedureId": Field(*uuid_value("procedureId"), optional=True),
    "name": Field(*string("name", 200, 2)),
    "sessions": Field(*integer("sessions", 1, 365)),
    "rate": Field(*number("rate", 0, 99999999)),
    "area": Field(*string("area", 120), optional=True),
    "intervalWeeks": Field(*integer("intervalWeeks", 1, 104), optional=True),
    "intervalDays": Field(*integer("intervalDays", 1, 730), optional=True),
}

_items = object_list("items", 40)

PLAN = {
    "name": Field(*string("name", 200, 2)),
    "planType": Field(*one_of("planType", ("PACKAGE", "SINGLE"))),
    "items": Field(
        _items[0],
        (lambda v: isinstance(v, list) and len(v) >= 1, "items must contain at least 1 elements"),
        *_items[1:], items=ITEM),
    "packageValidity": Field(*string("packageValidity", 40), optional=True),
    "procedurePackageId": Field(*uuid_value("procedurePackageId"), optional=True),
    "discountPercent": Field(*number("discountPercent", 0, 100), optional=True),
    "validTill": _date("validTill"),
    "screeningCautions": Field(*string_list("screeningCautions", 20, 200), optional=True),
    "discountReason": Field(*string("discountReason", 160), optional=True),
    "taxRateId": Field(*uuid_value("taxRateId"), optional=True),
    "paymentPlan": Field(*string("paymentPlan", 80), optional=True),
    "injectablesAcknowledgements": Field(
        *string_list("injectablesAcknowledgements", 10, 300), optional=True),
}

# class-validator reports a subclass's own fields ahead of the inherited ones.
REVISION = {"changeReason": Field(*string("changeReason", 500, 3)), **PLAN}

WITHDRAWAL = {"reason": Field(*string("reason", 500, 3))}

CONVERSION = {
    "amountNow": Field(*number("amountNow", 0)),
    "paymentMode": Field(*one_of("paymentMode", PAYMENT_MODES)),
    "paymentPlan": Field(*string("paymentPlan", 120), optional=True),
}


def _to_number(value):
    """@Type(() => Number), applied before validation."""
    if value is None or isinstance(value, (dict, list)):
        return value
    if isinstance(value, str):
        stripped = value.strip()
        if not stripped:
            return 0
        try:
            parsed = float(stripped)
        except ValueError:
            return float("nan")
        return int(parsed) if parsed.is_integer() else parsed
    return int(value) if isinstance(value, bool) else value


def numeric(body, keys: tuple):
    if not isinstance(body, dict):
        return body
    return {k: _to_number(v) if k in keys else v for k, v in body.items()}


def plan_body(body):
    body = numeric(body, ("discountPercent",))
    if isinstance(body, dict) and isinstance(body.get("items"), list):
        body["items"] = [numeric(item, _ITEM_NUMBERS) for item in body["items"]]
    return body

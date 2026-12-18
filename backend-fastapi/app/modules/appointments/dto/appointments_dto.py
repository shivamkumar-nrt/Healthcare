"""The query DTOs of the appointment reads."""

import math
import re

from fastapi import Request

from app.core.dto import Field, check, enum_of, integer, string, uuid_value

SESSION_TYPES = ("OPD", "Surgery", "Teleconsultation", "Procedure")
REFERRAL_TYPES = ("Internal", "External-Out", "External-In")
REFERRAL_URGENCY = ("Routine", "Urgent", "Emergency")
REFERRAL_STATUSES = ("Pending", "Accepted", "Completed", "Declined", "Cancelled", "No Show")

# validator.js isISO8601, non-strict, as @IsDateString runs it.
_ISO8601 = re.compile(
    r"([\+-]?\d{4}(?!\d{2}\b))((-?)((0[1-9]|1[0-2])(\3([12]\d|0[1-9]|3[01]))?|W([0-4]\d|5[0-3])"
    r"(-?[1-7])?|(00[1-9]|0[1-9]\d|[12]\d{2}|3([0-5]\d|6[1-6])))([T\s]((([01]\d|2[0-3])((:?)"
    r"[0-5]\d)?|24:?00)([\.,]\d+(?!:))?)?(\17[0-5]\d([\.,]\d+)?)?([zZ]|([\+-])([01]\d|2[0-3]):?"
    r"([0-5]\d)?)?)?)?", re.ASCII)


def date_string(key: str) -> tuple:
    return ((lambda v: isinstance(v, str) and bool(_ISO8601.fullmatch(v)),
             f"{key} must be a valid ISO 8601 date string"),)


def _uuid(key: str, optional: bool = True) -> Field:
    return Field(*uuid_value(key), optional=optional)


def _text(key: str, maximum: int) -> Field:
    return Field(*string(key, maximum), optional=True)


def _date(key: str) -> Field:
    return Field(*date_string(key), optional=True)


def _whole(key: str, low: int, high: int | None = None) -> Field:
    return Field(*integer(key, low, high), optional=True)


def _enum(key: str, values: tuple) -> Field:
    return Field(*enum_of(key, values), optional=True)


META_PATIENTS = {"q": _text("q", 160), "limit": _whole("limit", 1, 50)}
AVAILABILITY = {
    "doctorId": _uuid("doctorId", False),
    "branchId": _uuid("branchId", False),
    "appointmentDate": Field(*date_string("appointmentDate")),
    "visitType": _enum("visitType", SESSION_TYPES),
    "excludeAppointmentId": _uuid("excludeAppointmentId"),
    "durationMinutes": _whole("durationMinutes", 5, 240),
}
QUEUE = {"appointmentDate": _date("appointmentDate"), "search": _text("search", 120),
         "doctorId": _uuid("doctorId"), "branchId": _uuid("branchId")}
QUEUE_DISPLAY = {"branchId": _uuid("branchId"), "nextLimit": _whole("nextLimit", 1, 10)}
DASHBOARD = {"appointmentDate": _date("appointmentDate"), "branchId": _uuid("branchId")}
BOARD = {"appointmentDate": _date("appointmentDate"), "branchId": _uuid("branchId"),
         "search": _text("search", 120)}
REFERRALS = {
    "page": _whole("page", 1),
    "limit": _whole("limit", 1, 100),
    "sortBy": _text("sortBy", 24),
    "sortOrder": _text("sortOrder", 4),
    "appointmentDate": _date("appointmentDate"),
    "search": _text("search", 120),
    "status": _enum("status", REFERRAL_STATUSES),
    "referralType": _enum("referralType", REFERRAL_TYPES),
    "urgency": _enum("urgency", REFERRAL_URGENCY),
    "patientId": _uuid("patientId"),
    "sourceDoctorId": _uuid("sourceDoctorId"),
    "targetDoctorId": _uuid("targetDoctorId"),
    "dateFrom": _date("dateFrom"),
    "dateTo": _date("dateTo"),
}
_NUMERIC = ("page", "limit", "durationMinutes", "nextLimit")


def _number(value):
    """@Type(() => Number)."""
    if not isinstance(value, str):
        return math.nan
    value = value.strip()
    if not value:
        return 0
    try:
        result = float(value) if "_" not in value else math.nan
    except ValueError:
        return math.nan
    return int(result) if math.isfinite(result) and result.is_integer() else result


def read(request: Request, fields: dict) -> dict:
    """The validated query. A repeated parameter arrives as a list, which fails its rule."""
    query: dict = {}
    for key, value in request.query_params.multi_items():
        query[key] = value if key not in query else [query[key], value]
    for key in _NUMERIC:
        if key in query and key in fields:
            query[key] = _number(query[key])
    return check(query, fields)

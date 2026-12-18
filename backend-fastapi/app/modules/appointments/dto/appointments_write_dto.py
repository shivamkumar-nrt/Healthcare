"""The request bodies of booking, editing, progressing and vitals."""

import math
import re

from app.common.guards.auth import is_uuid
from app.core.dto import Field, check, enum_of, integer, number, string, uuid_value
from app.common.pipes.validation import is_email
from app.modules.appointments.dto.appointments_dto import (REFERRAL_STATUSES, REFERRAL_TYPES,
                                                REFERRAL_URGENCY, SESSION_TYPES,
                                                date_string)
from app.modules.appointments.entity.appointments_entity import STATUSES

_TIME = re.compile(r"([01]\d|2[0-3]):([0-5]\d)", re.ASCII)


def _start_time() -> Field:
    return Field((lambda v: isinstance(v, str) and bool(_TIME.fullmatch(v)),
                  "startTime must be in HH:mm format."),
                 (lambda v: isinstance(v, str), "startTime must be a string"))


def _uuid(key: str, optional: bool = False) -> Field:
    return Field(*uuid_value(key), optional=optional)


def _text(key: str, maximum: int) -> Field:
    return Field(*string(key, maximum), optional=True)


_VISIT_TYPE = Field(*enum_of("visitType", SESSION_TYPES), optional=True)
# Create is also the update DTO (PartialType), checked with `partial`.
CREATE = {
    **{key: _uuid(key) for key in ("patientId", "doctorId", "departmentId", "branchId")},
    "appointmentDate": Field(*date_string("appointmentDate")),
    "startTime": _start_time(),
    "visitType": _VISIT_TYPE,
    "reason": _text("reason", 1000),
    "notes": _text("notes", 2000),
    "resourceId": _uuid("resourceId", True),
}
RESCHEDULE = {
    "appointmentDate": Field(*date_string("appointmentDate")),
    "startTime": _start_time(),
    **{key: _uuid(key, True) for key in ("doctorId", "departmentId", "branchId")},
    "visitType": _VISIT_TYPE,
    "notes": _text("notes", 2000),
}


def _required(key: str, maximum: int, empty: str) -> Field:
    longest, is_string = string(key, maximum)
    return Field(longest, (lambda v: v is not None and v != "", empty), is_string)


UNPAID = {"reason": _required("reason", 1000, "reason should not be empty")}


def status(body) -> dict:
    """The reason is validated only when the new status drops the visit."""
    dropping = isinstance(body, dict) and body.get("status") in ("cancelled", "no_show")
    reason = (_required("cancellationReason", 500,
                        "A reason is required to cancel or mark a no-show.")
              if dropping else Field(optional=True))
    return check(body, {"status": Field(*enum_of("status", STATUSES)),
                        "cancellationReason": reason})


_WHOLE = ("pulse", "spo2", "respiratoryRate")
_DECIMAL = ("temp", "weight", "height")


def _to_number(value):
    """@Type(() => Number) on a body value."""
    if value is None or isinstance(value, (int, float)) and not isinstance(value, bool):
        return value
    if isinstance(value, bool):
        return int(value)
    if isinstance(value, str):
        if not value.strip():
            return 0
        try:
            return float(value) if "_" not in value else math.nan
        except ValueError:
            return math.nan
    return math.nan


VITALS = {
    "bp": _text("bp", 16),
    "pulse": Field(*integer("pulse", -math.inf), optional=True),
    "temp": Field(*number("temp", -math.inf, decimals=None), optional=True),
    "spo2": Field(*integer("spo2", -math.inf), optional=True),
    "weight": Field(*number("weight", -math.inf, decimals=None), optional=True),
    "height": Field(*number("height", -math.inf, decimals=None), optional=True),
    "respiratoryRate": Field(*integer("respiratoryRate", -math.inf), optional=True),
    "painScore": Field(*integer("painScore", 0, 10), optional=True),
    "notes": _text("notes", 2000),
}
# No @Min on these: drop the rule the helpers add.
for _key in (*_WHOLE, *_DECIMAL):
    VITALS[_key].rules = VITALS[_key].rules[1:]


def vitals(body) -> dict:
    if isinstance(body, dict):
        body = {key: _to_number(value) if key in (*_WHOLE, *_DECIMAL, "painScore") else value
                for key, value in body.items()}
    return check(body, VITALS)


def _every(test):
    return lambda v: all(test(x) for x in (v if isinstance(v, list) else [v]))


NOTE = {
    "items": Field(
        (_every(lambda x: isinstance(x, str) and len(x) <= 1000),
         "each value in items must be shorter than or equal to 1000 characters"),
        (_every(lambda x: isinstance(x, str)), "each value in items must be a string"),
        (lambda v: isinstance(v, list), "items must be an array")),
    "sharedWithUserIds": Field(
        (_every(lambda x: isinstance(x, str) and is_uuid(x)),
         "each value in sharedWithUserIds must be a UUID"),
        (lambda v: isinstance(v, list), "sharedWithUserIds must be an array"), optional=True),
}
SERIES = {
    "frequency": Field(*enum_of("frequency", ("daily", "weekly", "monthly"))),
    "interval": Field(*integer("interval", 1, 12), optional=True),
    "occurrences": Field(*integer("occurrences", 2, 52)),
}
FOLLOW_UP = {
    "followUpDate": Field(*date_string("followUpDate"), optional=True),
    "followUpTime": Field(
        (lambda v: isinstance(v, str) and bool(_TIME.fullmatch(v)),
         "followUpTime must be in HH:mm format."),
        (lambda v: isinstance(v, str), "followUpTime must be a string"), optional=True),
    "status": Field(*enum_of("status", ("scheduled", "rescheduled", "completed", "cancelled",
                                        "no_show")), optional=True),
}


def service(body) -> dict:
    """A free-text line needs its name and price; a catalogue line brings both."""
    free = not (isinstance(body, dict) and body.get("procedureCatalogId"))
    anything = Field(optional=True)
    name = _required("name", 200, "name should not be empty") if free else anything
    price = Field(*number("unitPrice", 0, 10_000_000)) if free else anything
    return check(body, {"procedureCatalogId": _uuid("procedureCatalogId", True), "name": name,
                        "quantity": Field(*integer("quantity", 1, 99), optional=True),
                        "unitPrice": price})


_PHONE = re.compile(r"[+0-9()\-\s]{6,32}")


def _contact(*rules: tuple) -> Field:
    """@IsOptional plus @ValidateIf(value !== '')."""
    return Field(*((lambda v, test=test: v == "" or test(v), message) for test, message in rules),
                 optional=True)


REFERRAL = {
    "patientId": _uuid("patientId"),
    "sourceAppointmentId": _uuid("sourceAppointmentId", True),
    "sourceDoctorId": _uuid("sourceDoctorId"),
    "sourceDepartmentId": _uuid("sourceDepartmentId"),
    "sourceBranchId": _uuid("sourceBranchId"),
    "targetDoctorId": _uuid("targetDoctorId", True),
    "targetDepartmentId": _uuid("targetDepartmentId", True),
    "targetDoctorName": _text("targetDoctorName", 160),
    "targetDepartmentName": _text("targetDepartmentName", 160),
    "targetHospitalName": _text("targetHospitalName", 200),
    "targetDoctorEmail": _contact(
        (lambda v: isinstance(v, str) and len(v) <= 320,
         "targetDoctorEmail must be shorter than or equal to 320 characters"),
        (is_email, "Enter a valid doctor email address")),
    "targetDoctorPhone": _contact(
        (lambda v: isinstance(v, str) and bool(_PHONE.fullmatch(v)),
         "Enter a valid doctor phone number")),
    "referralType": Field(*enum_of("referralType", REFERRAL_TYPES)),
    "urgency": Field(*enum_of("urgency", REFERRAL_URGENCY), optional=True),
    "diagnosis": _text("diagnosis", 2000),
    "reason": _text("reason", 2000),
    "notes": _text("notes", 4000),
    "referralDate": Field(*date_string("referralDate"), optional=True),
    "targetAppointmentDate": Field(*date_string("targetAppointmentDate"), optional=True),
}
_FROM_CONSULTATION = ("patientId", "sourceAppointmentId", "sourceDoctorId", "sourceDepartmentId",
                      "sourceBranchId", "referralDate")
CONSULTATION_REFERRAL = {k: v for k, v in REFERRAL.items() if k not in _FROM_CONSULTATION}


def referral_status(body) -> dict:
    """A decline needs its reason; other statuses may carry notes."""
    given = body if isinstance(body, dict) else {}
    declined = given.get("status") == "Declined"
    value = given.get("feedbackNotes")
    notes = Field(optional=True)
    if declined or value is not None:
        if declined and not (isinstance(value, str) and value.strip()):
            message = "A reason is required to decline a referral."
        elif not isinstance(value, str):
            message = "feedbackNotes must be a string"
        else:
            message = "feedbackNotes must be shorter than or equal to 4000 characters"
        notes = Field((lambda v: isinstance(v, str) and len(v) <= 4000
                       and not (declined and not v.strip()), message))
    return check(body, {"status": Field(*enum_of("status", REFERRAL_STATUSES)),
                        "feedbackNotes": notes})

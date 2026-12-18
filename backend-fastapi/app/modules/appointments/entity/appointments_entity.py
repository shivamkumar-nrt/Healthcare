"""Appointment constants and the pure value helpers (dates, numbers, ages)."""

from datetime import UTC, date, datetime
from decimal import Decimal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from app.common.interceptors.response import iso_utc
from app.common.pipes.pagination import Config
from app.core.service_catalogue import plain_number

ACTIVE = ("scheduled", "confirmed", "checked_in", "in_consultation")
WAITING = ("scheduled", "confirmed", "checked_in")
OPD_VISIT_TYPES = ("OPD", "Teleconsultation")
CLINICIAN_ROLES = ("doctors", "aesthetic consultant", "therapist", "dermatologist",
                   "aesthetic consultant / counsellor")
DEFAULT_TIME_ZONE = "Asia/Kolkata"

# doctor-role.sql.ts
DOCTOR_ROLE_SQL = ("(LOWER(COALESCE(r.name, '')) LIKE '%doctor%'"
                   " OR LOWER(COALESCE(r.name, '')) LIKE '%dermatolog%'"
                   " OR LOWER(COALESCE(r.name, '')) LIKE '%aesthetic consultant%')")
CALENDAR_COLOR = r"#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})"


def js(value):
    """A database value as TypeORM hands it to JSON.stringify."""
    if isinstance(value, datetime):
        return iso_utc(value.astimezone(UTC).replace(tzinfo=None) if value.tzinfo else value)
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, UUID):
        return str(value)
    if isinstance(value, Decimal):
        return float(value)
    if isinstance(value, list):
        return [js(v) for v in value]
    return value


def wall_clock(value: str | None) -> str | None:
    """BaseEntity reads createdAt/updatedAt as UTC wall-clock. On the tables where those
    columns are timestamptz that shifts them by the server's own offset, as NestJS does."""
    if not value:
        return value
    moment = datetime.fromisoformat(value.replace("Z", "+00:00"))
    return iso_utc(moment.astimezone().replace(tzinfo=None))


def local_midnight(value: str | None) -> str | None:
    """A date out of a raw query: the pg driver makes it local midnight."""
    if not value:
        return value
    return iso_utc(datetime.fromisoformat(value).astimezone(UTC).replace(tzinfo=None))


def number(value):
    """Number(x || 0), written the way JavaScript writes it."""
    try:
        return plain_number(float(value or 0))
    except (TypeError, ValueError):
        return 0


def zoned_now(zone: str) -> tuple[str, int]:
    """(ISO date, minutes since midnight) on the clinic's clock."""
    try:
        now = datetime.now(ZoneInfo((zone or "").strip() or DEFAULT_TIME_ZONE))
    except (ZoneInfoNotFoundError, ValueError):
        now = datetime.now(ZoneInfo(DEFAULT_TIME_ZONE))
    return now.date().isoformat(), now.hour * 60 + now.minute


def today_utc() -> str:
    return datetime.now(UTC).date().isoformat()


def minutes_of(value: str) -> int:
    hours, minutes = value.split(":")[:2]
    return int(hours) * 60 + int(minutes)


def clock(value: int) -> str:
    return f"{value // 60:02d}:{value % 60:02d}"


def age(date_of_birth: str | None) -> int | None:
    if not date_of_birth:
        return None
    try:
        born = date.fromisoformat(date_of_birth[:10])
    except ValueError:
        return None
    today = datetime.now(UTC).date()
    years = today.year - born.year - ((today.month, today.day) < (born.month, born.day))
    return years if years >= 0 else None


# -- the appointment list ------------------------------------------------------

LINKED_PATIENT = ('JOIN patients p ON p.id = a."patientId" AND p."deletedAt" IS NULL'
                  ' JOIN patient_tenant_links l ON l."patientId" = p.id'
                  ' AND l."tenantId" = a."tenantId" AND l."deletedAt" IS NULL')
_SORTABLE = ("appointmentDate", "startTime", "status", "visitType", "createdAt", "updatedAt",
             "patient.fullName", "patient.patientNumber", "doctor.profile.firstName",
             "doctor.profile.lastName", "department.name", "branch.name")
_SEARCHABLE = ("patient.fullName", "patient.patientNumber", "patient.phone", "patient.email",
               "doctor.profile.firstName", "doctor.profile.lastName", "department.name",
               "branch.name", "reason", "notes")
_COLUMNS = {
    **{c: f'a."{c}"' for c in ("appointmentDate", "startTime", "status", "visitType",
                              "createdAt", "updatedAt", "tenantId", "patientId", "doctorId",
                              "departmentId", "branchId", "reason", "notes")},
    **{f"patient.{c}": f'p."{c}"' for c in ("fullName", "patientNumber", "phone", "email")},
    "doctor.profile.firstName": 'up."firstName"', "doctor.profile.lastName": 'up."lastName"',
    "department.name": "d.name", "branch.name": "b.name",
}
LIST = Config(
    columns=_COLUMNS, sortable=_SORTABLE, searchable=_SEARCHABLE,
    default_sort=(("appointmentDate", "DESC"), ("startTime", "ASC")),
    filterable={"tenantId": ("$eq",), "appointmentDate": ("$eq", "$gte", "$lte"),
                **{c: ("$eq", "$in") for c in ("patientId", "doctorId", "departmentId",
                                               "branchId", "status", "visitType")}},
)

LIST_SOURCE = (f"appointments a {LINKED_PATIENT}"
               ' LEFT JOIN users u ON u.id = a."doctorId" AND u."deletedAt" IS NULL'
               ' LEFT JOIN user_profiles up ON up."userId" = u.id AND up."deletedAt" IS NULL'
               ' LEFT JOIN departments d ON d.id = a."departmentId" AND d."deletedAt" IS NULL'
               ' LEFT JOIN branches b ON b.id = a."branchId" AND b."deletedAt" IS NULL')


# -- appointment status flow ---------------------------------------------------

STATUSES = ("scheduled", "confirmed", "checked_in", "in_consultation", "completed",
            "cancelled", "no_show")
TRANSITIONS = {
    "scheduled": ("confirmed", "checked_in", "cancelled", "no_show"),
    "confirmed": ("checked_in", "scheduled", "cancelled", "no_show"),
    "checked_in": ("in_consultation", "no_show"),
    "in_consultation": ("completed",),
}

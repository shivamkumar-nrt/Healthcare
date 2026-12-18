"""Lookups and value formats shared by the patient journey services."""

from datetime import UTC, date, datetime
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy.engine import Connection

from app.common.filters.errors import not_found
from app.common.interceptors.response import iso_utc
from app.modules.patient_journey.repository import patient_journey_common_repository as repo
from app.modules.patient_journey.entity.patient_journey_entity import CLINIC_ZONE


def patient_or_404(conn: Connection, patient_id: str, tenant_id: str) -> dict:
    row = repo.find_patient(conn, patient_id, tenant_id)
    if not row:
        raise not_found("Patient not found")
    return row[0]


def instant(value: datetime | None) -> datetime | None:
    """A stored timestamp as a moment. Zoneless ones were written by NestJS as local time."""
    return None if value is None else value.astimezone(UTC)


def utc(value: datetime | None) -> datetime | None:
    """A zoneless column the database fills itself (createdAt), which holds UTC."""
    return None if value is None else value.replace(tzinfo=UTC)


def local(value: datetime) -> datetime:
    """An aware moment as NestJS writes it into a zoneless column."""
    return value.astimezone().replace(tzinfo=None)


def iso(value: datetime | None) -> str | None:
    return None if value is None else iso_utc(value.astimezone(UTC))


def moment(value: datetime | None) -> tuple[str, str | None]:
    """toClinicMoment: the clinic-local date and HH:mm of an aware moment."""
    if value is None:
        return "", None
    there = value.astimezone(CLINIC_ZONE)
    return there.date().isoformat(), f"{there:%H:%M}"


def day(value: date | None) -> str | None:
    return value.isoformat() if value else None


def num(value) -> int | float:
    """A number as JavaScript prints it."""
    value = float(value or 0)
    return int(value) if value.is_integer() else value


def fixed(value, places: int = 2) -> str:
    """Number.prototype.toFixed."""
    step = Decimal(1).scaleb(-places)
    return str(Decimal(float(value or 0)).quantize(step, rounding=ROUND_HALF_UP))


def profile_name(conn: Connection, user_id: str | None) -> str | None:
    if not user_id:
        return None
    found = repo.profile_names(conn, user_id)
    if not found:
        return None
    return " ".join(v for v in (found[0]["firstName"], found[0]["lastName"]) if v) or None

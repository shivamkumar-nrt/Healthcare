"""Row serialising and journalling shared by the procedure-rooms services."""

import uuid
from datetime import UTC, date, datetime
from decimal import Decimal

from app.core.activity import log_activity
from app.common.interceptors.response import iso_utc
from app.core.service_catalogue import plain_number

_UTC_COLUMNS = ("createdAt", "updatedAt", "deletedAt", "statusChangedAt")


def entity(row) -> dict:
    """A table row as TypeORM serialises the entity."""
    out = {}
    for key, value in row.items():
        if isinstance(value, uuid.UUID):
            value = str(value)
        elif isinstance(value, datetime):
            value = (iso_utc(value) if key in _UTC_COLUMNS
                     else iso_utc(value.astimezone(UTC)))
        elif isinstance(value, date):
            value = value.isoformat()
        elif isinstance(value, Decimal):
            value = plain_number(value)
        out[key] = value
    return out


def journal(data: dict | None) -> dict | None:
    """NestJS journals a Date object as {}; core's mask covers createdAt and updatedAt."""
    if data is None:
        return None
    return {k: {} if v is not None and k in ("deletedAt", "statusChangedAt", "lastCleanedAt")
            else v for k, v in data.items()}


def log(conn, request, user, action, entity_type, entity_id, old, new) -> None:
    log_activity(conn, request, user, action, entity_type, str(entity_id),
                 journal(old), journal(new))

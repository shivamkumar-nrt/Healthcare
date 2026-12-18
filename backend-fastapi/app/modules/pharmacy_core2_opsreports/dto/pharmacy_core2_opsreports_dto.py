"""Request validation schemas for the ops reports."""

from app.core import dto
from app.core.jsdate import is_iso8601
from app.modules.pharmacy_core2_opsreports.entity.pharmacy_core2_opsreports_entity import MOVEMENT_CLASSES


def _date(key):
    return dto.Field((is_iso8601, f"{key} must be a valid ISO 8601 date string"), optional=True)


def _uuid(key):
    return dto.Field(*dto.uuid_value(key), optional=True)


RANGE = {"dateFrom": _date("dateFrom"), "dateTo": _date("dateTo")}
GRN = {"supplierId": _uuid("supplierId"), **RANGE}
AUDIT = {
    "entityType": dto.Field(*dto.string("entityType", 64), optional=True),
    "actorUserId": _uuid("actorUserId"),
    "limit": dto.Field(*dto.integer("limit", 1, 1000), optional=True), **RANGE}
MOVEMENT = {
    "windowDays": dto.Field(*dto.integer("windowDays", 1, 365), optional=True),
    "asOf": _date("asOf"),
    "movement": dto.Field(*dto.one_of("movement", MOVEMENT_CLASSES), optional=True)}

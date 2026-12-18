"""All data access for the blood bank audit. Receives an open connection."""

from app.core.blood_bank import db, http
from app.modules.blood_bank_audit.entity.blood_bank_audit_entity import (
    EVENTS_TABLE, PAGINATION, TABLE, TIMELINE_EVENT_CAP, TIMELINE_ORDER, UNITS_TABLE,
)


def list_page(conn, request, tenant_id: str, mapper, where: tuple, params: dict):
    return http.list_page(
        conn, request, PAGINATION, TABLE, tenant_id, mapper,
        where=where, params=params, deleted=True)


def find_unit(conn, tenant_id: str, unit_id: str):
    return db.find_one(conn, UNITS_TABLE, tenant_id, id=unit_id)


def unit_events(conn, tenant_id: str, unit_id: str) -> list:
    return db.find(conn, EVENTS_TABLE, tenant_id, unitId=unit_id,
                   order=TIMELINE_ORDER, limit=TIMELINE_EVENT_CAP)

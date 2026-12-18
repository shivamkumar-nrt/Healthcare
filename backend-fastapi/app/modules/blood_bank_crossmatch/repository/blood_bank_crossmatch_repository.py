"""All data access for blood bank cross matches. Receives an open connection."""

from app.core.blood_bank import db, http
from app.modules.blood_bank_crossmatch.entity.blood_bank_crossmatch_entity import CONFIG, TABLE


def list_page(conn, request, tenant_id: str, mapper, where: tuple, params: dict):
    return http.list_page(conn, request, CONFIG, TABLE, tenant_id, mapper,
                          where=where, params=params)


def find_one(conn, tenant_id: str, match_id: str, *, lock: bool = False):
    return db.find_one(conn, TABLE, tenant_id, lock=lock, id=match_id)


def count_active_reservations(conn, tenant_id: str, **filters) -> int:
    return db.count(conn, "blood_bank_reservations", tenant_id, status="ACTIVE", **filters)


def find_request(conn, tenant_id: str, request_id):
    return db.find_one(conn, "blood_bank_requests", tenant_id, id=request_id)


def find_component(conn, tenant_id: str, component_id):
    return db.find_one(conn, "blood_bank_components", tenant_id, id=component_id)


def count_open(conn, tenant_id: str, request_id, component_id, statuses: tuple) -> int:
    return db.count(conn, TABLE, tenant_id, requestId=request_id,
                    componentId=component_id, status=statuses)


def insert(conn, values: dict) -> dict:
    return db.insert(conn, TABLE, values)


def update(conn, row: dict, changes: dict) -> dict:
    return db.update(conn, TABLE, row, changes)

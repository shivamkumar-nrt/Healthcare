"""All data access for blood bank reservations. Receives an open connection; owns no transactions."""

from app.core.blood_bank import db, http
from app.modules.blood_bank_reservations.entity.blood_bank_reservations_entity import (
    CONFIG, CROSS_MATCH_TABLE, TABLE)


def list_page(conn, request, tenant_id: str, response, where: tuple, params: dict):
    return http.list_page(conn, request, CONFIG, TABLE, tenant_id, response,
                          where=where, params=params)


def find_by_id(conn, tenant_id: str, reservation_id: str, lock: bool = False):
    if lock:
        return db.find_one(conn, TABLE, tenant_id, lock=True, id=reservation_id)
    return db.find_one(conn, TABLE, tenant_id, id=reservation_id)


def find_cross_match(conn, tenant_id: str, cross_match_id: str):
    return db.find_one(conn, CROSS_MATCH_TABLE, tenant_id, id=cross_match_id)


def count_active(conn, tenant_id: str, **where) -> int:
    return db.count(conn, TABLE, tenant_id, status="ACTIVE", **where)


def insert(conn, values: dict) -> dict:
    return db.insert(conn, TABLE, values)


def update(conn, row: dict, values: dict) -> dict:
    return db.update(conn, TABLE, row, values)

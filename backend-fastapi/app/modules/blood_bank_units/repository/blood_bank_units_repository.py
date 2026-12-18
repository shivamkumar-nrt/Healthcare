"""Data access for blood units. Reads go through the shared blood bank query helpers."""

from sqlalchemy.engine import Connection

from app.core.blood_bank import db, http
from app.modules.blood_bank_units.entity.blood_bank_units_entity import CONFIG, DONORS_TABLE, TABLE


def donors_by_id(conn: Connection, tenant_id: str, donor_ids: list) -> list:
    return db.find(conn, DONORS_TABLE, tenant_id, id=donor_ids)


def list_page(conn: Connection, request, tenant_id: str, where: list, params: dict):
    return http.list_page(conn, request, CONFIG, TABLE, tenant_id, where=where, params=params)


def find_unit(conn: Connection, tenant_id: str, unit_id: str):
    return db.find_one(conn, TABLE, tenant_id, id=unit_id)

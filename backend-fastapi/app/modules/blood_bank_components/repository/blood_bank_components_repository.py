"""All data access for blood bank components. Receives an open connection."""

from app.core.blood_bank import db, http
from app.modules.blood_bank_components.entity.blood_bank_components_entity import (
    CONFIG, LOCATIONS_TABLE, TABLE, TESTS_TABLE, UNITS_TABLE)


def page(conn, request, tenant_id: str, where: list, params: dict):
    return http.list_page(conn, request, CONFIG, TABLE, tenant_id, where=where, params=params)


def find_units(conn, tenant_id: str, unit_ids: list):
    return db.find(conn, UNITS_TABLE, tenant_id, id=unit_ids)


def find_component(conn, tenant_id: str, component_id: str):
    return db.find_one(conn, TABLE, tenant_id, id=component_id)


def find_tests(conn, tenant_id: str, unit_id):
    return db.find(conn, TESTS_TABLE, tenant_id, unitId=unit_id)


def count_for_unit(conn, tenant_id: str, unit_id):
    return db.count(conn, TABLE, tenant_id, unitId=unit_id)


def find_active_locations(conn, tenant_id: str, blood_bank_id, location_ids: list):
    return db.find(conn, LOCATIONS_TABLE, tenant_id, bloodBankId=blood_bank_id,
                   status="ACTIVE", id=location_ids)


def insert(conn, values: dict):
    return db.insert(conn, TABLE, values)

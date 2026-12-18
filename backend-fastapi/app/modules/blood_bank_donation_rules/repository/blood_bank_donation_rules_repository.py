"""Data access for donation rules. Row access goes through the shared blood bank helpers."""

from app.core.blood_bank import core, db, http
from app.modules.blood_bank_donation_rules.entity.blood_bank_donation_rules_entity import CONFIG, TABLE


def assert_blood_bank(conn, tenant_id: str, bank_id: str) -> None:
    core.assert_blood_bank(conn, tenant_id, bank_id)


def require_donation_type(conn, tenant_id: str, donation_type: str) -> None:
    core.require_master(conn, tenant_id, "DONATION_TYPE", donation_type)


def find(conn, tenant_id: str, rule_id: str, lock: bool = False):
    return db.find_one(conn, TABLE, tenant_id, lock=lock, id=rule_id)


def list_page(conn, request, tenant_id: str, mapper):
    return http.list_page(conn, request, CONFIG, TABLE, tenant_id, mapper)


def insert(conn, values: dict) -> dict:
    return db.insert(conn, TABLE, values)


def update(conn, rule: dict, changes: dict) -> dict:
    return db.update(conn, TABLE, rule, changes)

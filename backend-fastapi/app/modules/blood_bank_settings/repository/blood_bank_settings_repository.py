"""All data access for blood bank settings. Receives an open connection."""

from app.core.blood_bank import db
from app.modules.blood_bank_settings.entity.blood_bank_settings_entity import TABLE


def known_test_type_codes(conn, tenant_id: str, wanted: list) -> set:
    return {m["code"] for m in db.find(conn, "blood_bank_masters", tenant_id,
                                       type="TEST_TYPE", isActive=True, code=wanted)}


def find_locked(conn, tenant_id: str):
    return db.find_one(conn, TABLE, tenant_id, lock=True)


def update(conn, row, changes: dict) -> dict:
    return db.update(conn, TABLE, row, changes)


def insert(conn, values: dict) -> dict:
    return db.insert(conn, TABLE, values)

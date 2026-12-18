"""All data access for blood-bank masters. Receives an open connection."""

from app.core.blood_bank import db, http
from app.modules.blood_bank_masters.entity.blood_bank_masters_entity import CONFIG, TABLE


def list_page(conn, request, tenant_id: str, response):
    return http.list_page(conn, request, CONFIG, TABLE, tenant_id, response)


def find_by_id(conn, tenant_id: str, master_id: str):
    return db.find_one(conn, TABLE, tenant_id, id=master_id)


def lock_by_id(conn, tenant_id: str, master_id: str):
    return db.find_one(conn, TABLE, tenant_id, lock=True, id=master_id)


def of_type(conn, tenant_id: str, master_type: str) -> list:
    return db.find(conn, TABLE, tenant_id, type=master_type)


def code_exists(conn, tenant_id: str, master_type: str, code: str) -> bool:
    return db.find_one(conn, TABLE, tenant_id, type=master_type, code=code) is not None


def insert(conn, values: dict) -> dict:
    return db.insert(conn, TABLE, values)


def update(conn, master: dict, changes: dict) -> dict:
    return db.update(conn, TABLE, master, changes)


def soft_delete(conn, tenant_id: str, master_id: str) -> None:
    db.soft_delete(conn, TABLE, tenant_id, master_id)

"""Data access for blood requests. Row access goes through the shared blood bank helpers."""

from app.core.blood_bank import db, http
from app.modules.blood_bank_requests.entity.blood_bank_requests_entity import CONFIG, TABLE


def patients_by_id(conn, ids: list) -> list:
    return db.rows(conn, 'SELECT id, "patientNumber", "fullName" FROM patients'
                         ' WHERE id IN :ids AND "deletedAt" IS NULL', ids=ids) if ids else []


def list_page(conn, request, tenant_id: str, where: tuple, params: dict):
    return http.list_page(conn, request, CONFIG, TABLE, tenant_id, where=where, params=params)


def find(conn, tenant_id: str, request_id: str):
    return db.find_one(conn, TABLE, tenant_id, id=request_id)


def find_by_key(conn, tenant_id: str, key: str):
    return db.find_one(conn, TABLE, tenant_id, idempotencyKey=key)


def find_department(conn, tenant_id: str, department_id: str):
    return db.find_one(conn, "departments", tenant_id, id=department_id)


def insert(conn, values: dict) -> dict:
    return db.insert(conn, TABLE, values)


def update(conn, row: dict, changes: dict):
    return db.update(conn, TABLE, row, changes)


def count_active_reservations(conn, tenant_id: str, request_id: str) -> int:
    return db.count(conn, "blood_bank_reservations", tenant_id, requestId=request_id,
                    status="ACTIVE")

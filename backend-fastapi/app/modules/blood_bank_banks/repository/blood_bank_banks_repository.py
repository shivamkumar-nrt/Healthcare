"""All data access for blood bank facilities. Receives an open connection."""

from app.core.blood_bank import db, http
from app.modules.blood_bank_banks.entity.blood_bank_banks_entity import CONFIG, TABLE


def list_page(conn, request, tenant_id: str, mapper):
    return http.list_page(conn, request, CONFIG, TABLE, tenant_id, mapper)


def find_branch(conn, tenant_id: str, branch_id: str):
    return db.find_one(conn, "branches", tenant_id, id=branch_id)


def find_by_code(conn, tenant_id: str, code: str):
    return db.find_one(conn, TABLE, tenant_id, code=code)


def insert(conn, values: dict) -> dict:
    return db.insert(conn, TABLE, values)


def find_locked(conn, tenant_id: str, bank_id: str):
    return db.find_one(conn, TABLE, tenant_id, lock=True, id=bank_id)


def update(conn, bank: dict, changes: dict) -> dict:
    return db.update(conn, TABLE, bank, changes)


def count_units(conn, tenant_id: str, bank_id: str) -> int:
    return db.count(conn, "blood_bank_units", tenant_id, bloodBankId=bank_id)


def count_components(conn, tenant_id: str, bank_id: str) -> int:
    return db.count(conn, "blood_bank_components", tenant_id, bloodBankId=bank_id)


def count_open_requests(conn, tenant_id: str, bank_id: str, closed: tuple) -> int:
    return db.scalar(
        conn, 'SELECT count(*) FROM blood_bank_requests WHERE "tenantId" = :tenant'
              ' AND "bloodBankId" = :bank AND "deletedAt" IS NULL'
              " AND status NOT IN :closed",
        tenant=tenant_id, bank=bank_id, closed=closed)


def soft_delete(conn, tenant_id: str, bank_id: str) -> None:
    db.soft_delete(conn, TABLE, tenant_id, bank_id)

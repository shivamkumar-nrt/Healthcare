"""Pharmacy medicine import SQL."""

from app.core.pharmacy_common import fetch_all, fetch_one, insert, update
from app.modules.pharmacy_medicine_import.entity.pharmacy_medicine_import_entity import MEDICINES


def active_suppliers(conn, tenant_id) -> list[dict]:
    return fetch_all(
        conn, 'SELECT id, name FROM pharmacy_suppliers WHERE "tenantId" = :t'
              ' AND "isActive" = true AND "deletedAt" IS NULL', t=tenant_id)


def find_existing_medicine(conn, tenant_id, name, strength, pack):
    return fetch_one(
        conn, 'SELECT id FROM pharmacy_medicines WHERE "tenantId" = :t AND "deletedAt" IS NULL'
              ' AND name = :n AND strength = :s AND "packSize" = :p LIMIT 1',
        t=tenant_id, n=name, s=strength, p=pack)


def insert_medicine(conn, values: dict) -> dict:
    return insert(conn, MEDICINES, values)


def update_medicine(conn, medicine, values: dict) -> dict:
    return update(conn, MEDICINES, medicine, values)

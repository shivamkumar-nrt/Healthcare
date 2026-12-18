"""All SQL for taking deliveries in. Receives an open connection; owns no transactions."""

from app.core.pharmacy_common import fetch_all, fetch_one, find, update
from app.modules.pharmacy_orders_purchase.entity.pharmacy_orders_purchase_entity import ITEMS, ORDERS


def pos_settings_row(conn, tenant: str):
    return fetch_one(conn, 'SELECT * FROM pharmacy_pos_settings WHERE "tenantId" = :t'
                           ' AND "deletedAt" IS NULL', t=tenant)


def find_supplier(conn, tenant: str, supplier_id):
    return find(conn, "pharmacy_suppliers", tenant, supplier_id)


def find_medicine(conn, tenant: str, medicine_id):
    return find(conn, "pharmacy_medicines", tenant, medicine_id)


def pack_rows(conn, tenant: str, ids: list):
    return fetch_all(
        conn, 'SELECT id, "unitsPerPurchaseUnit" FROM pharmacy_medicines WHERE "tenantId" = :t'
              ' AND "deletedAt" IS NULL AND id = ANY(CAST(:ids AS uuid[]))',
        t=tenant, ids=ids)


def medicines_by_ids(conn, tenant: str, ids: list):
    return fetch_all(
        conn, 'SELECT * FROM pharmacy_medicines WHERE "tenantId" = :t AND "deletedAt" IS NULL'
              ' AND id = ANY(CAST(:ids AS uuid[]))',
        t=tenant, ids=ids)


def active_batches(conn, tenant: str, medicine_id):
    return fetch_all(conn, 'SELECT * FROM pharmacy_medicine_batches WHERE "tenantId" = :t'
                           ' AND "medicineId" = :m AND status::text = \'Active\''
                           ' AND "deletedAt" IS NULL', t=tenant, m=medicine_id)


def update_medicine(conn, medicine: dict, patch: dict):
    return update(conn, "pharmacy_medicines", medicine, patch)


def update_item(conn, item: dict, values: dict):
    return update(conn, ITEMS, item, values)


def update_order(conn, order: dict, values: dict):
    return update(conn, ORDERS, order, values)

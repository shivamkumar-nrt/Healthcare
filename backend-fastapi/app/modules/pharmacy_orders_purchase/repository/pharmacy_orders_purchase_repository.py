"""All SQL for purchase orders. Receives an open connection; owns no transactions."""

from sqlalchemy.engine import Connection

from app.core.pharmacy_common import fetch_all, fetch_one, insert, update
from app.common.pipes.pagination import paginate
from app.modules.pharmacy_orders_purchase.entity.pharmacy_orders_purchase_entity import CONFIG, ITEMS, ORDERS


def find_order(conn: Connection, tenant: str, order_id, lock: bool = False):
    return fetch_one(conn, f'SELECT * FROM {ORDERS} WHERE id = :i AND "tenantId" = :t'
                           f' AND "deletedAt" IS NULL{" FOR UPDATE" if lock else ""}',
                     i=order_id, t=tenant)


def items_of(conn: Connection, tenant: str, order_id) -> list[dict]:
    return fetch_all(conn, f'SELECT * FROM {ITEMS} WHERE "purchaseOrderId" = :o'
                           ' AND "tenantId" = :t AND "deletedAt" IS NULL ORDER BY id', o=order_id, t=tenant)


def items_with_labels(conn: Connection, order_ids: list):
    return fetch_all(
        conn, 'SELECT i.*, m."salesUnitLabel" AS sales, m."purchaseUnitLabel" AS purchase,'
              f' m."unitsPerPurchaseUnit" AS pack FROM {ITEMS} i LEFT JOIN pharmacy_medicines m'
              ' ON m.id = i."medicineId" AND m."deletedAt" IS NULL'
              ' WHERE i."purchaseOrderId" = ANY(CAST(:ids AS uuid[])) AND i."deletedAt" IS NULL'
              ' ORDER BY i.id',
        ids=order_ids)


def supplier_names(conn: Connection, supplier_ids: list):
    return fetch_all(
        conn, 'SELECT id, name FROM pharmacy_suppliers WHERE id = ANY(CAST(:ids AS uuid[]))'
              ' AND "deletedAt" IS NULL', ids=supplier_ids)


def paginate_orders(conn: Connection, tenant: str, query: dict):
    return paginate(
        conn, query, CONFIG, select="po.*", source=f"{ORDERS} po",
        where=['po."tenantId" = :tenant', 'po."deletedAt" IS NULL'], params={"tenant": tenant})


def any_medicine_exists(conn: Connection):
    return fetch_one(
        conn, 'SELECT 1 AS x FROM pharmacy_medicines WHERE "deletedAt" IS NULL LIMIT 1')


def active_medicines(conn: Connection, tenant: str, ids: list):
    return fetch_all(conn, 'SELECT * FROM pharmacy_medicines WHERE "tenantId" = :t AND "isActive"'
                           ' AND "deletedAt" IS NULL AND id = ANY(CAST(:ids AS uuid[]))',
                     t=tenant, ids=ids)


def insert_item(conn: Connection, values: dict):
    return insert(conn, ITEMS, values)


def insert_order(conn: Connection, values: dict):
    return insert(conn, ORDERS, values)


def bump_supplier(conn: Connection, supplier: dict, values: dict):
    return update(conn, "pharmacy_suppliers", supplier, values)


def update_order(conn: Connection, order: dict, values: dict):
    return update(conn, ORDERS, order, values)


def rewrite_order(conn: Connection, order_id, values: dict) -> None:
    sets = ", ".join(f'"{k}" = %({k})s' for k in values)
    conn.exec_driver_sql(f'UPDATE {ORDERS} SET {sets}, "updatedAt" = now() WHERE id = %(id)s',
                         {**values, "id": order_id})


def delete_items(conn: Connection, order_id, tenant: str) -> None:
    conn.exec_driver_sql(
        f'DELETE FROM {ITEMS} WHERE "purchaseOrderId" = %(o)s AND "tenantId" = %(t)s',
        {"o": order_id, "t": tenant})


def find_supplier(conn: Connection, supplier_id, tenant: str):
    return fetch_one(conn, 'SELECT * FROM pharmacy_suppliers WHERE id = :i'
                           ' AND "tenantId" = :t AND "deletedAt" IS NULL',
                     i=supplier_id, t=tenant)


def medicine_rates(conn: Connection, tenant: str, ids: list):
    return fetch_all(
        conn, 'SELECT id, "purchasePrice", "unitsPerPurchaseUnit" FROM'
              ' pharmacy_medicines WHERE "tenantId" = :t AND "deletedAt" IS NULL'
              ' AND id = ANY(CAST(:ids AS uuid[]))',
        t=tenant, ids=ids)

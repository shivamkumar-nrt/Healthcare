"""All SQL for purchase returns. Receives an open connection; owns no transactions."""

from sqlalchemy.engine import Connection

from app.core.pharmacy_common import fetch_all, fetch_one, find, insert, update
from app.modules.pharmacy_core_returns.entity.pharmacy_core_returns_entity import ITEMS, NOTES


def items_of(conn: Connection, note_id) -> list:
    return fetch_all(conn, f'SELECT * FROM {ITEMS} WHERE "purchaseReturnId" = :n'
                           ' AND "deletedAt" IS NULL ORDER BY "createdAt", id', n=note_id)


def supplier_by_id(conn: Connection, supplier_id) -> dict | None:
    return fetch_one(conn, 'SELECT * FROM pharmacy_suppliers WHERE id = :i'
                           ' AND "deletedAt" IS NULL', i=supplier_id)


def find_note(conn: Connection, tenant_id: str, note_id, lock: bool = False):
    if lock:
        return find(conn, NOTES, tenant_id, note_id, lock=True)
    return find(conn, NOTES, tenant_id, note_id)


def find_supplier(conn: Connection, tenant_id: str, supplier_id):
    return find(conn, "pharmacy_suppliers", tenant_id, supplier_id)


def find_batch(conn: Connection, tenant_id: str, batch_id):
    return find(conn, "pharmacy_medicine_batches", tenant_id, batch_id)


def find_medicine(conn: Connection, tenant_id: str, medicine_id):
    return find(conn, "pharmacy_medicines", tenant_id, medicine_id)


def medicine_by_id(conn: Connection, medicine_id) -> dict | None:
    return fetch_one(conn, 'SELECT * FROM pharmacy_medicines WHERE id = :i'
                           ' AND "deletedAt" IS NULL', i=medicine_id)


def medicine_units(conn: Connection, medicine_id) -> dict | None:
    return fetch_one(
        conn, 'SELECT "salesUnitLabel", "purchaseUnitLabel", "unitsPerPurchaseUnit"'
              ' FROM pharmacy_medicines WHERE id = :i AND "deletedAt" IS NULL', i=medicine_id)


def insert_note(conn: Connection, values: dict) -> dict:
    return insert(conn, NOTES, values)


def insert_item(conn: Connection, values: dict) -> dict:
    return insert(conn, ITEMS, values)


def update_note(conn: Connection, note: dict, values: dict) -> dict:
    return update(conn, NOTES, note, values)


def list_notes(conn: Connection, tenant_id: str, query: dict) -> list:
    where, params = ['"tenantId" = :t', '"deletedAt" IS NULL'], {"t": tenant_id}
    for key, clause in (("supplierId", '"supplierId" = :supplierId'), ("status", "status = :status"),
                        ("dateFrom", '"noteDate" >= CAST(:dateFrom AS date)'),
                        ("dateTo", '"noteDate" <= CAST(:dateTo AS date)')):
        if query.get(key):
            where.append(clause)
            params[key] = query[key]
    return fetch_all(conn, f"SELECT * FROM {NOTES} WHERE {' AND '.join(where)}"
                           ' ORDER BY "noteDate" DESC, "createdAt"', **params)

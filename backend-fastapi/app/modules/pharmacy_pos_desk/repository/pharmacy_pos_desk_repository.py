"""Pharmacy POS desk SQL."""

from app.core.pharmacy_common import fetch_all, fetch_one, find, insert, update
from app.modules.pharmacy_pos_desk.entity.pharmacy_pos_desk_entity import (COMMUNICATIONS, HELD_BILLS, HELD_ITEMS,
                                                  LIST_CAP, REORDER_REQUESTS)


def items_of(conn, bill_ids: list) -> list:
    return fetch_all(conn, 'SELECT * FROM pharmacy_pos_held_bill_items WHERE "heldBillId" ='
                           ' ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL',
                     ids=[str(i) for i in bill_ids]) if bill_ids else []


def list_held(conn, tenant_id, query: dict) -> list:
    where, params = ['"tenantId" = :t', "status = 'Held'", '"deletedAt" IS NULL'], {}
    for key in ("branchId", "pharmacyId"):
        if query.get(key):
            where.append(f'"{key}" = :{key}')
            params[key] = query[key]
    return fetch_all(conn, f"SELECT * FROM pharmacy_pos_held_bills WHERE {' AND '.join(where)}"
                           f' ORDER BY "createdAt" DESC LIMIT {LIST_CAP}',
                     t=tenant_id, **params)


def insert_held_bill(conn, values: dict) -> dict:
    return insert(conn, HELD_BILLS, values)


def insert_held_item(conn, values: dict) -> dict:
    return insert(conn, HELD_ITEMS, values)


def find_held_bill(conn, tenant_id, bill_id):
    return find(conn, HELD_BILLS, tenant_id, bill_id, lock=True)


def update_held_bill(conn, bill, values: dict) -> dict:
    return update(conn, HELD_BILLS, bill, values)


def tenant_names(conn, ids: list) -> list:
    return fetch_all(
        conn, 'SELECT id, name FROM tenants WHERE id = ANY(CAST(:ids AS uuid[]))'
              ' AND "deletedAt" IS NULL', ids=ids)


def branch_names(conn, ids, tenant_id) -> list:
    return fetch_all(
        conn, 'SELECT name FROM branches WHERE id = ANY(CAST(:ids AS uuid[]))'
              ' AND "tenantId" = :t AND "deletedAt" IS NULL ORDER BY name',
        ids=ids, t=tenant_id)


def find_reorder_request(conn, tenant_id, request_id):
    return find(conn, REORDER_REQUESTS, tenant_id, request_id, lock=True)


def appointment_branch(conn, appointment_id, tenant_id):
    return fetch_one(conn, 'SELECT "branchId" FROM appointments WHERE id = :i AND'
                           ' "tenantId" = :t AND "deletedAt" IS NULL',
                     i=appointment_id, t=tenant_id)


def update_reorder_request(conn, row, values: dict) -> dict:
    return update(conn, REORDER_REQUESTS, row, values)


def insert_communication(conn, values: dict) -> dict:
    return insert(conn, COMMUNICATIONS, values)

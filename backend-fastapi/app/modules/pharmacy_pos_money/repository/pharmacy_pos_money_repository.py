"""All SQL for refunds, supplier bills and payments, and cash closures."""

from sqlalchemy.engine import Connection

from app.core.pharmacy_common import fetch_all, fetch_one, find, insert, soft_delete, update
from app.modules.pharmacy_pos_money.entity.pharmacy_pos_money_entity import (CASH_CLOSURES, CREDIT_NOTE_REFUNDS, CREDIT_NOTES,
                                                   PAYMENT_ALLOCATIONS, PAYMENT_CREDITS,
                                                   PURCHASE_RETURNS, SUPPLIER_BILLS,
                                                   SUPPLIER_PAYMENTS, SUPPLIERS)


# ------------------------------------------------------------------ credit-note refund

def find_credit_note_locked(conn: Connection, tenant_id: str, note_id: str):
    return find(conn, CREDIT_NOTES, tenant_id, note_id, lock=True)


def update_credit_note(conn: Connection, note: dict, changes: dict) -> None:
    update(conn, CREDIT_NOTES, note, changes)


def insert_refund(conn: Connection, values: dict) -> None:
    insert(conn, CREDIT_NOTE_REFUNDS, values)


# ------------------------------------------------------------------ supplier bills

def find_supplier(conn: Connection, tenant_id: str, supplier_id):
    return find(conn, SUPPLIERS, tenant_id, supplier_id)


def bill_number_taken(conn: Connection, tenant_id: str, supplier_id, number: str):
    return fetch_one(conn, 'SELECT 1 AS x FROM pharmacy_supplier_bills WHERE "tenantId" = :t'
                           ' AND "supplierId" = :s AND "supplierBillNo" = :n AND "deletedAt" IS NULL'
                           ' LIMIT 1', t=tenant_id, s=supplier_id, n=number)


def insert_bill(conn: Connection, values: dict) -> dict:
    return insert(conn, SUPPLIER_BILLS, values)


def find_bill_locked(conn: Connection, tenant_id: str, bill_id):
    return find(conn, SUPPLIER_BILLS, tenant_id, bill_id, lock=True)


def bill_allocations(conn: Connection, tenant_id: str, bill_id) -> list:
    return fetch_all(conn, 'SELECT amount FROM pharmacy_supplier_payment_allocations'
                           ' WHERE "tenantId" = :t AND "billId" = :b AND "deletedAt" IS NULL',
                     t=tenant_id, b=bill_id)


def update_bill(conn: Connection, bill: dict, changes: dict) -> None:
    update(conn, SUPPLIER_BILLS, bill, changes)


# ------------------------------------------------------------------ supplier payments

def supplier_bills_locked(conn: Connection, tenant_id: str, supplier_id) -> list:
    return fetch_all(conn, 'SELECT * FROM pharmacy_supplier_bills WHERE "tenantId" = :t'
                           ' AND "supplierId" = :s AND "deletedAt" IS NULL FOR UPDATE',
                     t=tenant_id, s=supplier_id)


def find_purchase_return_locked(conn: Connection, tenant_id: str, return_id):
    return find(conn, PURCHASE_RETURNS, tenant_id, return_id, lock=True)


def insert_payment(conn: Connection, values: dict) -> dict:
    return insert(conn, SUPPLIER_PAYMENTS, values)


def insert_allocation(conn: Connection, values: dict) -> None:
    insert(conn, PAYMENT_ALLOCATIONS, values)


def insert_payment_credit(conn: Connection, values: dict) -> None:
    insert(conn, PAYMENT_CREDITS, values)


def update_purchase_return(conn: Connection, note: dict, changes: dict) -> None:
    update(conn, PURCHASE_RETURNS, note, changes)


# ------------------------------------------------------------------ cash closure

def _drawer(query: dict) -> tuple[str, dict]:
    where, params = [], {}
    for name in ("branchId", "pharmacyId"):
        if query.get(name) is None:
            where.append(f'"{name}" IS NULL')
        else:
            where.append(f'"{name}" = :{name}')
            params[name] = query[name]
    return " AND ".join(where), params


def closure_on(conn: Connection, tenant: str, query: dict, business: str) -> dict | None:
    where, params = _drawer(query)
    return fetch_one(conn, 'SELECT * FROM pharmacy_cash_closures WHERE "tenantId" = :t'
                           f' AND {where} AND "businessDate" = :d AND "deletedAt" IS NULL LIMIT 1',
                     t=tenant, d=business, **params)


def insert_closure(conn: Connection, values: dict) -> dict:
    return insert(conn, CASH_CLOSURES, values)


def find_closure_locked(conn: Connection, tenant_id: str, closure_id):
    return find(conn, CASH_CLOSURES, tenant_id, closure_id, lock=True)


def update_closure(conn: Connection, row: dict, changes: dict) -> None:
    update(conn, CASH_CLOSURES, row, changes)


def delete_closure(conn: Connection, tenant_id: str, closure_id) -> None:
    soft_delete(conn, CASH_CLOSURES, tenant_id, closure_id)


def list_closures(conn: Connection, tenant: str, query: dict) -> list:
    where, params = ['"tenantId" = :t'], {"t": tenant}
    where.append('("deletedAt" IS NULL OR "reopenedAt" IS NOT NULL)'
                 if query.get("includeReopened") else '"deletedAt" IS NULL')
    for key, clause in (("dateFrom", '"businessDate" >= :dateFrom'),
                        ("dateTo", '"businessDate" <= :dateTo'),
                        ("branchId", '"branchId" = :branchId')):
        if query.get(key):
            where.append(clause)
            params[key] = query[key]
    return fetch_all(conn, f"SELECT * FROM pharmacy_cash_closures WHERE {' AND '.join(where)}"
                           ' ORDER BY "businessDate" DESC, "closedAt" DESC LIMIT 400', **params)

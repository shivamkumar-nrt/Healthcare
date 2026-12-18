"""All SQL for the pharmacy file importers. Receives an open connection; owns no transactions."""

from sqlalchemy.engine import Connection

from app.core import pharmacy_common as common
from app.core.pharmacy_common import fetch_all, fetch_one, scalar
from app.modules.pharmacy_imports.entity.pharmacy_imports_entity import SUPPLIERS_TABLE, WALLET_TABLE


def find_supplier(conn: Connection, tenant: str, column: str, key: str):
    return fetch_one(
        conn, 'SELECT * FROM pharmacy_suppliers WHERE "tenantId" = :t AND "deletedAt" IS NULL'
              f' AND {column} = :k LIMIT 1', t=tenant, k=key)


def update_supplier(conn: Connection, existing: dict, values: dict) -> None:
    common.update(conn, SUPPLIERS_TABLE, existing, values)


def insert_supplier(conn: Connection, values: dict) -> None:
    common.insert(conn, SUPPLIERS_TABLE, values)


def patients_of_clinic(conn: Connection, tenant: str, column: str, value, limit: int) -> list:
    return fetch_all(
        conn, 'SELECT p.* FROM patients p JOIN patient_tenant_links l ON l."patientId" = p.id'
              ' AND l."tenantId" = :t AND l."deletedAt" IS NULL'
              f' WHERE p."deletedAt" IS NULL AND p."{column}" = :v LIMIT {limit}',
        t=tenant, v=value)


def wallet_balance(conn: Connection, tenant: str, patient_id):
    return scalar(
        conn, 'SELECT COALESCE(SUM(amount), 0) FROM patient_wallet_entries WHERE'
              ' "tenantId" = :t AND "patientId" = :p AND "deletedAt" IS NULL',
        t=tenant, p=patient_id)


def insert_wallet_entry(conn: Connection, values: dict) -> None:
    common.insert(conn, WALLET_TABLE, values)


def supplier_names(conn: Connection, tenant: str) -> list:
    return fetch_all(conn, 'SELECT id, name, code FROM pharmacy_suppliers WHERE'
                           ' "tenantId" = :t AND "deletedAt" IS NULL', t=tenant)


def find_supplier_bill(conn: Connection, tenant: str, supplier_id: str, bill_no: str):
    return fetch_one(conn, 'SELECT id FROM pharmacy_supplier_bills WHERE "tenantId" = :t'
                           ' AND "supplierId" = :s AND "supplierBillNo" = :n'
                           ' AND "deletedAt" IS NULL LIMIT 1',
                     t=tenant, s=supplier_id, n=bill_no)


def active_suppliers(conn: Connection, tenant: str) -> list:
    return fetch_all(
        conn, 'SELECT id, name, gstin FROM pharmacy_suppliers WHERE "tenantId" = :t'
              ' AND "isActive" = true AND "deletedAt" IS NULL ORDER BY id', t=tenant)


def medicine_catalogue(conn: Connection, tenant: str) -> list:
    return fetch_all(
        conn, 'SELECT id, code, name, "genericName", strength, "unitsPerPurchaseUnit" FROM'
              ' pharmacy_medicines WHERE "tenantId" = :t AND "deletedAt" IS NULL ORDER BY id',
        t=tenant)


def find_goods_receipt(conn: Connection, tenant: str, supplier_id: str, invoice_no: str):
    return fetch_one(
        conn, 'SELECT id, code FROM pharmacy_goods_receipts WHERE "tenantId" = :t'
              ' AND "supplierId" = :s AND "supplierInvoiceNo" = :n'
              ' AND "deletedAt" IS NULL LIMIT 1',
        t=tenant, s=supplier_id, n=invoice_no)

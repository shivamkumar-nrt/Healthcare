"""All SQL for pharmacy patients. Receives an open connection; owns no transactions."""

from sqlalchemy.engine import Connection

from app.core.pharmacy_common import fetch_all, fetch_one, insert, update
from app.modules.pharmacy_core_patients.entity.pharmacy_core_patients_entity import ENTITLEMENTS, WALLET_FROM


def related(conn: Connection, table: str, row_id) -> dict | None:
    return fetch_one(conn, f'SELECT * FROM {table} WHERE id = :i AND "deletedAt" IS NULL',
                     i=row_id) if row_id else None


def batches_by(conn: Connection, tenant_id: str, column: str, value) -> list[dict]:
    return fetch_all(conn, f'SELECT * FROM pharmacy_medicine_batches WHERE {column} = :v'
                           ' AND "tenantId" = :t AND "deletedAt" IS NULL',
                     v=value, t=tenant_id)


def sale_lines(conn: Connection, tenant_id: str, ids: list) -> list[dict]:
    return fetch_all(
        conn, 'SELECT i."saleId", i.qty, s."invoiceNumber", s.code, s."invoiceDate",'
              ' s."patientId", s."customerName", s."customerMobile"'
              ' FROM pharmacy_pos_sale_items i JOIN pharmacy_pos_sales s ON s.id = i."saleId"'
              ' AND s."deletedAt" IS NULL WHERE s."tenantId" = :t AND i."deletedAt" IS NULL'
              ' AND i."batchId" = ANY(CAST(:ids AS uuid[])) ORDER BY s."createdAt" DESC',
        t=tenant_id, ids=ids)


def consumptions(conn: Connection, tenant_id: str, ids: list) -> list[dict]:
    return fetch_all(
        conn, 'SELECT c.*, d.name AS "storeName" FROM pharmacy_consumptions c'
              ' LEFT JOIN pharmacy_department_stores d ON d.id = c."departmentStoreId"'
              ' AND d."deletedAt" IS NULL WHERE c."tenantId" = :t AND c."deletedAt" IS NULL'
              ' AND c."batchId" = ANY(CAST(:ids AS uuid[]))', t=tenant_id, ids=ids)


def entitlements_for_patient(conn: Connection, tenant_id: str, patient_id: str) -> list[dict]:
    return fetch_all(
        conn, f'SELECT e.*, p."packageName", m.name AS "medicineName" FROM {ENTITLEMENTS} e'
              ' JOIN patient_packages p ON p.id = e."patientPackageId" AND p."deletedAt" IS NULL'
              ' LEFT JOIN pharmacy_medicines m ON m.id = e."medicineId" AND m."deletedAt" IS NULL'
              ' WHERE e."tenantId" = :t AND e."deletedAt" IS NULL AND p."patientId" = :p',
        t=tenant_id, p=patient_id)


def find_entitlement(conn: Connection, tenant_id: str, package_id, medicine_id) -> dict | None:
    return fetch_one(
        conn, f'SELECT * FROM {ENTITLEMENTS} WHERE "tenantId" = :t AND "patientPackageId" = :p'
              ' AND "medicineId" = :m AND "deletedAt" IS NULL LIMIT 1',
        t=tenant_id, p=package_id, m=medicine_id)


def update_entitlement(conn: Connection, existing: dict, values: dict) -> dict:
    return update(conn, ENTITLEMENTS, existing, values)


def insert_entitlement(conn: Connection, values: dict) -> dict:
    return insert(conn, ENTITLEMENTS, values)


def wallet_entries(conn: Connection, tenant_id: str, patient_id: str) -> list[dict]:
    return fetch_all(conn, f'SELECT *{WALLET_FROM} ORDER BY "createdAt" DESC LIMIT 200',
                     t=tenant_id, p=patient_id)


def wallet_balance(conn: Connection, tenant_id: str, patient_id: str):
    return fetch_one(conn, f"SELECT COALESCE(SUM(amount), 0) AS n{WALLET_FROM}",
                     t=tenant_id, p=patient_id)["n"]

"""All SQL for pharmacy loyalty. Receives an open connection."""

from app.core.pharmacy_common import fetch_all, fetch_one, insert, scalar
from app.modules.pharmacy_loyalty.entity.pharmacy_loyalty_entity import ENTRIES_TABLE, WALLET_TABLE


def balance(conn, tenant: str, patient_id: str):
    return scalar(conn, 'SELECT COALESCE(SUM(points), 0) FROM pharmacy_loyalty_entries'
                        ' WHERE "tenantId" = :t AND "patientId" = :p AND "deletedAt" IS NULL',
                  t=tenant, p=patient_id)


def recent_entries(conn, tenant: str, patient_id: str):
    return fetch_all(conn, 'SELECT * FROM pharmacy_loyalty_entries WHERE "tenantId" = :t AND'
                           ' "patientId" = :p AND "deletedAt" IS NULL'
                           ' ORDER BY "createdAt" DESC LIMIT 20', t=tenant, p=patient_id)


def patient_link(conn, tenant: str, patient_id: str):
    return fetch_one(conn, 'SELECT id FROM patient_tenant_links WHERE "patientId" = :p AND'
                           ' "tenantId" = :t AND "deletedAt" IS NULL', p=patient_id, t=tenant)


def wallet_held(conn, tenant: str, patient_id: str):
    return scalar(conn, 'SELECT COALESCE(SUM(amount), 0) FROM patient_wallet_entries'
                        ' WHERE "tenantId" = :t AND "patientId" = :p'
                        ' AND "deletedAt" IS NULL', t=tenant, p=patient_id)


def insert_wallet_entry(conn, values: dict):
    return insert(conn, WALLET_TABLE, values)


def insert_loyalty_entry(conn, values: dict):
    return insert(conn, ENTRIES_TABLE, values)

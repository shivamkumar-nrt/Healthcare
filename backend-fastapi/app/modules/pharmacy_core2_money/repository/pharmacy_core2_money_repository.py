"""All SQL for the patient wallet. Owns no transactions."""

from app.core.pharmacy_common import insert, scalar
from app.modules.pharmacy_core2_money.entity.pharmacy_core2_money_entity import WALLET_ENTRIES


def balance(conn, tenant_id: str, patient_id: str):
    return scalar(
        conn, 'SELECT COALESCE(SUM(amount), 0) FROM patient_wallet_entries WHERE'
              ' "tenantId" = :t AND "patientId" = :p AND "deletedAt" IS NULL',
        t=tenant_id, p=patient_id)


def add_entry(conn, values: dict):
    return insert(conn, WALLET_ENTRIES, values)

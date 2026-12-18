"""All SQL for ledger seals. Receives an open connection; owns no transactions."""

from app.core.pharmacy_common import fetch_all, fetch_one, insert
from app.modules.pharmacy_core_ledger.entity.pharmacy_core_ledger_entity import SEALS


def stock_transactions(conn, tenant_id: str, start: str, end: str) -> list:
    return fetch_all(conn, 'SELECT * FROM pharmacy_stock_transactions WHERE "tenantId" = :t'
                           ' AND "deletedAt" IS NULL'
                           ' AND DATE("transactionDate") BETWEEN :a AND :b',
                     t=tenant_id, a=start, b=end)


def activity_logs(conn, tenant_id: str, start: str, end: str) -> list:
    return fetch_all(conn, 'SELECT * FROM activity_logs WHERE "tenantId" = :t'
                           ' AND DATE("createdAt") BETWEEN :a AND :b',
                     t=tenant_id, a=start, b=end)


def period_sealed(conn, tenant_id: str, scope: str, start: str, end: str):
    return fetch_one(conn, f'SELECT 1 AS x FROM {SEALS} WHERE "tenantId" = :t AND scope = :s'
                           ' AND "deletedAt" IS NULL'
                           ' AND "periodStart" = :a AND "periodEnd" = :b',
                     t=tenant_id, s=scope, a=start, b=end)


def latest_seal(conn, tenant_id: str, scope: str):
    return fetch_one(conn, f'SELECT "chainHash" FROM {SEALS} WHERE "tenantId" = :t'
                           ' AND scope = :s AND "deletedAt" IS NULL'
                           ' ORDER BY "periodEnd" DESC, "createdAt" DESC LIMIT 1',
                     t=tenant_id, s=scope)


def insert_seal(conn, values: dict) -> dict:
    return insert(conn, SEALS, values)


def list_all(conn, tenant_id: str, scope: str | None) -> list:
    extra = " AND scope = :s" if scope else ""
    return fetch_all(
        conn, f'SELECT * FROM {SEALS} WHERE "tenantId" = :t AND "deletedAt" IS NULL'
              f'{extra} ORDER BY "periodStart" DESC LIMIT 500', t=tenant_id, s=scope)


def list_in_order(conn, tenant_id: str, scope: str) -> list:
    return fetch_all(conn, f'SELECT * FROM {SEALS} WHERE "tenantId" = :t'
                           ' AND scope = :s AND "deletedAt" IS NULL ORDER BY "periodStart"',
                     t=tenant_id, s=scope)

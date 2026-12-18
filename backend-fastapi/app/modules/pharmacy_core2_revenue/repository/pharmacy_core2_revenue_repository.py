"""All SQL for revenue-share agreements. Receives an open connection; owns no transactions."""

from app.core.pharmacy_common import fetch_all, find, insert, update
from app.core.pharmacy_core2 import entities
from app.modules.pharmacy_core2_revenue.entity.pharmacy_core2_revenue_entity import TABLE


def list_agreements(conn, tenant: str) -> list:
    return entities(fetch_all(
        conn, f'SELECT * FROM {TABLE} WHERE "tenantId" = :t AND "deletedAt" IS NULL'
              ' ORDER BY "isActive" DESC, "effectiveFrom" DESC', t=tenant))


def find_agreement(conn, tenant: str, agreement_id):
    return find(conn, TABLE, tenant, agreement_id)


def insert_agreement(conn, values: dict):
    return insert(conn, TABLE, values)


def update_agreement(conn, existing, changed: dict):
    return update(conn, TABLE, existing, changed)


def credit_notes_between(conn, tenant: str, start: str, end: str, branch) -> list:
    sql = ('SELECT "totalAmount", "taxableValue" FROM pharmacy_credit_notes WHERE "tenantId" = :t'
           ' AND "deletedAt" IS NULL AND "noteDate" BETWEEN :from AND :to')
    params = {"t": tenant, "from": start, "to": end}
    if branch:
        sql += ' AND "branchId" = :b'
        params["b"] = branch
    return fetch_all(conn, sql, **params)

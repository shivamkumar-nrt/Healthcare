"""All SQL for drug interactions. Receives an open connection."""

from app.core.pharmacy_common import fetch_all, find_or_404 as _find_or_404, insert as _insert
from app.core.pharmacy_common import soft_delete as _soft_delete, update as _update
from app.modules.pharmacy_drug_interactions.entity.pharmacy_drug_interactions_entity import TABLE


def list_all(conn, tenant: str, include_inactive) -> list:
    where = '"tenantId" = :t AND "deletedAt" IS NULL'
    if not include_inactive:
        where += ' AND "isActive"'
    return fetch_all(conn, f'SELECT * FROM {TABLE} WHERE {where}'
                           ' ORDER BY "ingredientA", "ingredientB"', t=tenant)


def live_rules(conn, tenant: str) -> list:
    return fetch_all(conn, f'SELECT * FROM {TABLE} WHERE "tenantId" = :t AND "deletedAt" IS NULL',
                     t=tenant)


def active_rules(conn, tenant: str) -> list:
    return fetch_all(conn, f'SELECT * FROM {TABLE} WHERE "tenantId" = :t AND "isActive"'
                           ' AND "deletedAt" IS NULL', t=tenant)


def medicines_by_ids(conn, tenant: str, ids: list) -> list:
    return fetch_all(conn, 'SELECT id, name, "genericName", composition FROM'
                           ' pharmacy_medicines WHERE "tenantId" = :t AND "deletedAt" IS NULL'
                           ' AND id = ANY(CAST(:ids AS uuid[]))', t=tenant, ids=ids)


def find_or_404(conn, tenant: str, row_id: str) -> dict:
    return _find_or_404(conn, TABLE, tenant, row_id, "Interaction not found")


def insert(conn, values: dict) -> dict:
    return _insert(conn, TABLE, values)


def update(conn, row: dict, values: dict) -> dict:
    return _update(conn, TABLE, row, values)


def soft_delete(conn, tenant: str, row_id) -> None:
    _soft_delete(conn, TABLE, tenant, row_id)

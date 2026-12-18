"""All SQL for insurance settlements. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import paginate
from app.modules.insurance_settlements.entity.insurance_settlements_entity import (
    RECONCILIATION_PAGINATION, RECONCILIATION_TABLE, SETTLEMENT_PAGINATION, SETTLEMENT_TABLE,
)


def _paginate(conn: Connection, query: dict, config, table: str, where: list, params: dict):
    return paginate(conn, query, config, select="t.id", source=f"{table} t", where=where,
                    params=params)


def paginate_settlements(conn: Connection, query: dict, where: list, params: dict):
    return _paginate(conn, query, SETTLEMENT_PAGINATION, SETTLEMENT_TABLE, where, params)


def paginate_reconciliations(conn: Connection, query: dict, where: list, params: dict):
    return _paginate(conn, query, RECONCILIATION_PAGINATION, RECONCILIATION_TABLE, where, params)


# ---------------------------------------------------------------- reconciliations

def reconciliation_id_for_settlement(conn: Connection, tenant_id: str, settlement_id: str):
    return conn.execute(
        text(f'SELECT id FROM {RECONCILIATION_TABLE} WHERE "settlementId" = :settlement'
             ' AND "tenantId" = :tenant AND "deletedAt" IS NULL LIMIT 1'),
        {"settlement": settlement_id, "tenant": tenant_id}).scalar()


def soft_delete_reconciliation(conn: Connection, row_id, tenant_id: str) -> None:
    conn.execute(
        text(f'UPDATE {RECONCILIATION_TABLE} SET "deletedAt" = now(), "updatedAt" = now()'
             ' WHERE id = :id AND "tenantId" = :tenant'),
        {"id": row_id, "tenant": tenant_id})


# ---------------------------------------------------------------- settlements

def settlement_id_for_claim(conn: Connection, tenant_id: str, claim_type: str, claim_id: str,
                            status: str | None = None):
    sql = (f'SELECT id FROM {SETTLEMENT_TABLE} WHERE "tenantId" = :tenant AND "claimType" = :type'
           ' AND "claimId" = :claim AND "deletedAt" IS NULL')
    if status:
        sql += " AND status = :status"
    return conn.execute(text(sql + " LIMIT 1"), {
        "tenant": tenant_id, "type": claim_type, "claim": claim_id, "status": status}).scalar()


def soft_delete_settlement(conn: Connection, row_id, tenant_id: str) -> None:
    conn.execute(
        text(f'UPDATE {SETTLEMENT_TABLE} SET "deletedAt" = now(), "updatedAt" = now()'
             ' WHERE id = :id AND "tenantId" = :tenant'),
        {"id": row_id, "tenant": tenant_id})

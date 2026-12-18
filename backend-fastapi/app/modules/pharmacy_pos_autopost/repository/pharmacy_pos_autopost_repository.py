"""All SQL for pharmacy auto-posting. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.core.pharmacy_common import fetch_all, fetch_one, scalar
from app.modules.pharmacy_pos_autopost.entity.pharmacy_pos_autopost_entity import OWN_TENDER, SALE_DATE, SIMPLE, TENDER_DATE


def _exists(source_type: str, id_column: str, event: str) -> str:
    return (f'EXISTS (SELECT 1 FROM pharmacy_vouchers v WHERE v."tenantId" = :t'
            f' AND v."sourceType" = \'{source_type}\' AND v."sourceId" = {id_column} AND {event}'
            ' AND v."deletedAt" IS NULL)')


def _created(source_type: str, id_column: str, event: str = "created") -> str:
    return _exists(source_type, id_column, f'v."sourceEvent" = \'{event}\'')


SALE_CREATED = _created("POS Sale", "s.id")
TENDER_POSTED = _exists("POS Payment", "p.id", "TRUE")
CLOSURE_CREATED = _created("Cash Closure", "c.id")


def _status_sql(source: str) -> str:
    if source == "POS Sale":
        return (f'SELECT COUNT(*) AS documents, COUNT(*) FILTER (WHERE {SALE_CREATED}) AS posted'
                ' FROM pharmacy_pos_sales s WHERE s."tenantId" = :t AND s."deletedAt" IS NULL'
                f" AND s.kind = 'Sale' AND {SALE_DATE} BETWEEN :f AND :u")
    if source == "POS Payment":
        return (f'SELECT COUNT(*) AS documents, COUNT(*) FILTER (WHERE {TENDER_POSTED}) AS posted'
                ' FROM pharmacy_pos_sale_payments p INNER JOIN pharmacy_pos_sales s'
                ' ON s.id = p."saleId" WHERE p."tenantId" = :t AND p."deletedAt" IS NULL'
                f" AND s.kind = 'Sale' AND {OWN_TENDER} AND {TENDER_DATE} BETWEEN :f AND :u")
    a, table, date_column, extra, event = SIMPLE[source]
    return (f'SELECT COUNT(*) AS documents,'
            f' COUNT(*) FILTER (WHERE {_created(source, f"{a}.id", event)}) AS posted'
            f' FROM {table} WHERE {a}."tenantId" = :t AND {a}."deletedAt" IS NULL{extra}'
            f' AND {date_column} BETWEEN :f AND :u')


def _candidate_sql(source: str) -> str:
    """Broader than "missing": syncing a current document posts nothing."""
    if source == "POS Sale":
        adjusted = _exists("POS Sale", "s.id", 'v."sourceEvent" = \'adjusted:\' || s."editCount"')
        return (
            'SELECT s.id FROM pharmacy_pos_sales s WHERE s."tenantId" = :t'
            " AND s.\"deletedAt\" IS NULL AND s.kind = 'Sale' AND ("
            f'({SALE_DATE} BETWEEN :f AND :u AND (NOT {SALE_CREATED}'
            f' OR (s."editCount" > 0 AND NOT {adjusted})))'
            ' OR EXISTS (SELECT 1 FROM pharmacy_pos_sale_payments p WHERE p."tenantId" = :t'
            f' AND p."saleId" = s.id AND p."deletedAt" IS NULL AND {OWN_TENDER}'
            f' AND {TENDER_DATE} BETWEEN :f AND :u AND NOT {TENDER_POSTED}))'
            f' ORDER BY {SALE_DATE} ASC, s."createdAt" ASC LIMIT :n')
    a, table, date_column, extra, event = SIMPLE[source]
    order = {"Stock Write-off": 'w."approvedAt" ASC',
             "Cash Closure": 'c."businessDate" ASC, c."closedAt" ASC'}.get(
        source, f'{date_column} ASC, {a}."createdAt" ASC')
    missing = f'NOT {_created(source, f"{a}.id", event)}'
    head = f'SELECT {a}.id FROM {table} WHERE {a}."tenantId" = :t'
    tail = f' AND {date_column} BETWEEN :f AND :u'
    if source == "Cash Closure":
        reversed_ = _created("Cash Closure", "c.id", "reopened")
        return (f'{head}{extra}{tail} AND ((c."deletedAt" IS NULL AND {missing}) OR'
                f' (c."reopenedAt" IS NOT NULL AND {CLOSURE_CREATED} AND NOT {reversed_}))'
                f' ORDER BY {order} LIMIT :n')
    if source == "Credit Note":
        refund = _exists("Credit Note", "n.id",
                         'v."sourceEvent" = \'refund:\' || CAST(n."refundedAmount" AS text)')
        missing = f'({missing} OR (n."refundedAmount" > 0 AND NOT {refund}))'
    return f'{head} AND {a}."deletedAt" IS NULL{extra}{tail} AND {missing} ORDER BY {order} LIMIT :n'


def active_branch_ids(conn: Connection, tenant: str) -> list:
    return [str(r["id"]) for r in fetch_all(
        conn, 'SELECT id FROM branches WHERE "tenantId" = :t AND "isActive"'
              ' AND "deletedAt" IS NULL', t=tenant)]


def has_ledger_accounts(conn: Connection, tenant: str) -> bool:
    return scalar(conn, 'SELECT COUNT(*) FROM pharmacy_ledger_accounts WHERE "tenantId" = :t'
                        ' AND "deletedAt" IS NULL', t=tenant) > 0


def source_counts(conn: Connection, tenant: str, source: str, start: str, to: str):
    return fetch_one(conn, _status_sql(source), t=tenant, f=start, u=to)


def candidate_ids(conn: Connection, tenant: str, source: str, start: str, to: str, limit: int):
    return conn.execute(text(_candidate_sql(source)),
                        {"t": tenant, "f": start, "u": to, "n": limit}).scalars().all()

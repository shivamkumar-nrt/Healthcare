"""All SQL for insurance queries. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import paginate
from app.modules.insurance_queries.entity.insurance_queries_entity import PAGINATION, TABLE


def paginate_ids(conn: Connection, query: dict, where: list, params: dict):
    return paginate(conn, query, PAGINATION, select="t.id",
                    source=f"{TABLE} t", where=where, params=params)


def soft_delete(conn: Connection, row_id, tenant_id: str) -> None:
    conn.execute(
        text(f'UPDATE {TABLE} SET "deletedAt" = now(), "updatedAt" = now()'
             ' WHERE id = :id AND "tenantId" = :tenant'),
        {"id": row_id, "tenant": tenant_id})


def open_target_ids(conn: Connection, table: str, tenant_id: str, branch_ids: list,
                    statuses) -> list:
    return conn.execute(
        text(f'SELECT id FROM {table} WHERE "tenantId" = :tenant AND "deletedAt" IS NULL'
             ' AND "branchId" = ANY(CAST(:branches AS uuid[]))'
             ' AND status::text = ANY(:statuses) ORDER BY "createdAt" DESC LIMIT 25'),
        {"tenant": tenant_id, "branches": branch_ids,
         "statuses": list(statuses)}).scalars().all()


def vings_query_exists(conn: Connection, tenant_id: str, vings_query_id) -> bool:
    return bool(conn.execute(
        text(f'SELECT 1 FROM {TABLE} WHERE "tenantId" = :tenant'
             ' AND "vingsQueryId" = :query AND "deletedAt" IS NULL'),
        {"tenant": tenant_id, "query": vings_query_id}).first())

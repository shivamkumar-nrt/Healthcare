"""All SQL for insurance documents. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.core import insurance_workflow as workflow
from app.core.insurance import attach, branch_scope, find, load
from app.common.guards.auth import User
from app.common.pipes.pagination import paginate
from app.modules.insurance_documents.entity.insurance_documents_entity import PAGINATION, RELATIONS, TABLE


def find_document(conn: Connection, user: User, row_id: str) -> dict:
    return find(conn, user, TABLE, row_id, "Document not found", RELATIONS)


def load_row(conn: Connection, table: str, row_id: str, tenant_id: str):
    return load(conn, table, row_id, tenant_id)


def hydrate(conn: Connection, row_id: str) -> dict:
    return attach(conn, load(conn, TABLE, row_id), RELATIONS)


def paginate_documents(conn: Connection, request, user: User, query: dict):
    where = ['t."tenantId" = :tenant', 't."deletedAt" IS NULL']
    params = {"tenant": user.tenant_id}
    branch_scope(conn, request, user, 't."branchId"', where, params)
    return paginate(conn, query, PAGINATION, select="t.id",
                    source=f"{TABLE} t", where=where, params=params)


def insert(conn: Connection, values: dict):
    return workflow.insert(conn, TABLE, values)


def save(conn: Connection, user: User, row_id: str, values: dict) -> None:
    workflow.save(conn, user, TABLE, row_id, values)


def soft_delete(conn: Connection, tenant_id: str, row_id: str) -> None:
    conn.execute(
        text(f'UPDATE {TABLE} SET "deletedAt" = now(), "updatedAt" = now()'
             ' WHERE id = :id AND "tenantId" = :tenant'),
        {"id": row_id, "tenant": tenant_id})

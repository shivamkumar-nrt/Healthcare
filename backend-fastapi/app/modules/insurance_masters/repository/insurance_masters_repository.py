"""All SQL for the insurance masters. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.core.insurance import attach, branch_scope, find, load
from app.common.guards.auth import User
from app.common.pipes.pagination import paginate
from app.modules.insurance_masters.entity.insurance_masters_entity import Master


def paginate_rows(conn: Connection, spec: Master, request, user: User, query: dict):
    where = ['t."tenantId" = :tenant', 't."deletedAt" IS NULL']
    params = {"tenant": user.tenant_id}
    branch_scope(conn, request, user, 't."branchId"', where, params)
    return paginate(
        conn, query, spec.pagination(), select="t.id", source=f"{spec.table} t{spec.joins}",
        where=where, params=params)


def hydrate(conn: Connection, table: str, row_id, relations: dict) -> dict:
    return attach(conn, load(conn, table, row_id), relations)


def find_row(conn: Connection, user: User, table: str, row_id: str, missing: str,
             relations: dict) -> dict:
    return find(conn, user, table, row_id, missing, relations)


def exists_duplicate(conn: Connection, table: str, condition: str, params: dict,
                     exclude: str | None = None) -> bool:
    sql = (f'SELECT 1 FROM {table} WHERE "tenantId" = :tenant AND "branchId" = :branch'
           f' AND "deletedAt" IS NULL AND {condition}')
    params = dict(params)
    if exclude:
        sql += " AND id != :exclude"
        params["exclude"] = exclude
    return bool(conn.execute(text(sql + " LIMIT 1"), params).first())


def exists_in_branch(conn: Connection, table: str, row_id, tenant_id: str, branch_id: str) -> bool:
    return bool(conn.execute(
        text(f'SELECT 1 FROM {table} WHERE id = :id AND "tenantId" = :tenant'
             ' AND "branchId" = :branch AND "deletedAt" IS NULL'),
        {"id": row_id, "tenant": tenant_id, "branch": branch_id}).first())


def count_by(conn: Connection, table: str, column: str, tenant_id: str, ids: list):
    return conn.execute(
        text(f'SELECT "{column}", count(*) FROM {table} WHERE "tenantId" = :tenant'
             f' AND "{column}" = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL'
             f' GROUP BY "{column}"'), {"tenant": tenant_id, "ids": ids})


def insert_row(conn: Connection, table: str, values: dict) -> str:
    names = ", ".join(f'"{name}"' for name in values)
    marks = ", ".join(f":{name}" for name in values)
    return str(conn.execute(
        text(f"INSERT INTO {table} ({names}) VALUES ({marks}) RETURNING id"), values
    ).scalar_one())


def update_row(conn: Connection, table: str, changed: dict, row_id, tenant_id: str) -> None:
    assignments = ", ".join(f'"{name}" = :{name}' for name in changed)
    conn.execute(
        text(f'UPDATE {table} SET {assignments}, "updatedAt" = now()'
             ' WHERE id = :id AND "tenantId" = :tenant'),
        {**changed, "id": row_id, "tenant": tenant_id})


def soft_delete_row(conn: Connection, table: str, row_id, tenant_id: str) -> None:
    conn.execute(
        text(f'UPDATE {table} SET "deletedAt" = now(), "updatedAt" = now()'
             ' WHERE id = :id AND "tenantId" = :tenant'),
        {"id": row_id, "tenant": tenant_id})

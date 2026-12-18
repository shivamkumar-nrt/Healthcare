"""All SQL for consultation services. Receives an open connection; owns no transactions."""

import json

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import paginate
from app.modules.consultation_services.entity.consultation_services_entity import (
    ARRAYS, JSON_COLUMNS, PAGINATION, SCOPED, SELECT, SOURCE)


def _binds(values: dict) -> tuple[list[str], dict]:
    """SQL placeholder per column, and the parameters for them."""
    params = {k: json.dumps(v) if k in JSON_COLUMNS else v for k, v in values.items()}
    placeholders = [
        f"CAST(:{k} AS uuid[])" if k in ARRAYS
        else f"CAST(:{k} AS jsonb)" if k in JSON_COLUMNS else f":{k}"
        for k in values
    ]
    return placeholders, params


def paginate_services(conn: Connection, tenant_id: str, query: dict, branch_id: str | None):
    where, params = [SCOPED], {"tenant": tenant_id}
    if branch_id:  # a service with no branches set is offered everywhere
        where.append('(cardinality(s."branchIds") = 0 OR CAST(:branch AS uuid) = ANY(s."branchIds"))')
        params["branch"] = branch_id
    return paginate(
        conn, query, PAGINATION, select=SELECT, source=SOURCE, where=where, params=params,
    )


def find_row(conn: Connection, tenant_id: str, service_id: str):
    return conn.execute(
        text(f"SELECT {SELECT} FROM {SOURCE} WHERE {SCOPED} AND s.id = :id"),
        {"tenant": tenant_id, "id": service_id},
    ).mappings().first()


def taken(conn: Connection, tenant_id: str, exclude, **equals) -> bool:
    where = "".join(f' AND "{column}" = :{column}' for column in equals)
    return conn.execute(
        text(f'SELECT 1 FROM consultation_services WHERE "tenantId" = :tenant'
             f' AND "deletedAt" IS NULL{where}'
             " AND id IS DISTINCT FROM CAST(:exclude AS uuid) LIMIT 1"),
        {"tenant": tenant_id, "exclude": exclude, **equals},
    ).first() is not None


def department_exists(conn: Connection, tenant_id: str, department_id) -> bool:
    return bool(conn.execute(
        text('SELECT 1 FROM departments WHERE id = :id AND "tenantId" = :tenant'
             ' AND "deletedAt" IS NULL'),
        {"id": department_id, "tenant": tenant_id},
    ).first())


def all_codes(conn: Connection, tenant_id: str):
    """Deleted rows included, so a code is not handed out twice."""
    return conn.execute(
        text('SELECT code FROM consultation_services WHERE "tenantId" = :tenant'),
        {"tenant": tenant_id},
    ).scalars()


def insert(conn: Connection, values: dict):
    placeholders, params = _binds(values)
    columns = ", ".join(f'"{key}"' for key in values)
    return conn.execute(
        text(f"INSERT INTO consultation_services ({columns})"
             f" VALUES ({', '.join(placeholders)}) RETURNING id"),
        params,
    ).scalar_one()


def update(conn: Connection, tenant_id: str, service_id: str, values: dict) -> None:
    placeholders, params = _binds(values)
    assignments = ", ".join(f'"{k}" = {p}' for k, p in zip(values, placeholders))
    conn.execute(
        text(f'UPDATE consultation_services SET {assignments}, "updatedAt" = now()'
             ' WHERE id = :_id AND "tenantId" = :_tenant'),
        {**params, "_id": service_id, "_tenant": tenant_id},
    )


def soft_delete(conn: Connection, tenant_id: str, service_id: str) -> None:
    conn.execute(
        text('UPDATE consultation_services SET "deletedAt" = now(), "updatedAt" = now()'
             ' WHERE id = :id AND "tenantId" = :tenant'),
        {"id": service_id, "tenant": tenant_id},
    )

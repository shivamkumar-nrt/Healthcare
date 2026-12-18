"""All SQL for the procedure catalogue. Receives an open connection; owns no transactions."""

import json

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import Config, paginate
from app.modules.procedure_catalog.entity.procedure_catalog_entity import (ARRAYS, JSON, PAGINATION, SCOPED, SELECT, SOURCE)


def find(conn: Connection, tenant_id: str, procedure_id: str):
    return conn.execute(
        text(f"SELECT {SELECT} FROM {SOURCE} WHERE {SCOPED} AND p.id = :id"),
        {"tenant": tenant_id, "id": procedure_id},
    ).mappings().first()


def ensure_defaults(conn: Connection, tenant_id: str, system_key: str, name: str) -> None:
    conn.execute(
        text(
            'WITH named AS (UPDATE procedure_catalog SET "systemKey" = :key'
            ' WHERE "tenantId" = :tenant AND "deletedAt" IS NULL AND "systemKey" IS NULL'
            " AND LOWER(name) = LOWER(:name) AND NOT EXISTS (SELECT 1 FROM procedure_catalog"
            ' WHERE "tenantId" = :tenant AND "systemKey" = :key) RETURNING id)'
            ' INSERT INTO procedure_catalog ("tenantId", "systemKey", code, name, category,'
            ' "estimatedDurationMinutes", "baseCost", "consentRequired", "isActive")'
            " SELECT :tenant, :key, 'AEC-CONSULT', :name, 'Consultation', 30, 0, false, true"
            " WHERE NOT EXISTS (SELECT 1 FROM named) AND NOT EXISTS (SELECT 1 FROM"
            ' procedure_catalog WHERE "tenantId" = :tenant AND "systemKey" = :key)'
            " ON CONFLICT DO NOTHING"
        ),
        {"tenant": tenant_id, "key": system_key, "name": name},
    )


def paginate_list(conn: Connection, tenant_id: str, query: dict, branch_id: str | None):
    where, params = [SCOPED], {"tenant": tenant_id}
    if branch_id:
        where.append('(cardinality(p."branchIds") = 0 OR CAST(:branch AS uuid) = ANY(p."branchIds"))')
        params["branch"] = branch_id
    return paginate(conn, query, PAGINATION, select=SELECT, source=SOURCE, where=where,
                    params=params)


def paginate_export(conn: Connection, tenant_id: str, query: dict):
    config = Config(**{**PAGINATION.__dict__, "default_limit": 1000, "max_limit": 1000})
    return paginate(conn, query, config, select=SELECT, source=SOURCE, where=[SCOPED],
                    params={"tenant": tenant_id})


def summary_rows(conn: Connection, tenant_id: str):
    return conn.execute(
        text('SELECT category, "isActive", "estimatedDurationMinutes" AS minutes'
             ' FROM procedure_catalog WHERE "tenantId" = :tenant AND "deletedAt" IS NULL'),
        {"tenant": tenant_id},
    ).mappings().all()


def suggestions(conn: Connection, tenant_id: str, table: str, columns: str, search: str, limit):
    return conn.execute(
        text(
            f'SELECT {columns} FROM {table} WHERE "tenantId" = :tenant AND "deletedAt" IS NULL'
            " AND (LOWER(name) LIKE :search OR LOWER(code) LIKE :search)"
            " ORDER BY name ASC LIMIT :limit"
        ),
        {"tenant": tenant_id, "search": f"%{search}%",
         "limit": 10 if limit is None else int(limit)},
    ).mappings().all()


def department_exists(conn: Connection, tenant_id: str, department_id: str):
    return conn.execute(
        text('SELECT 1 FROM departments WHERE id = :id AND "tenantId" = :tenant'
             ' AND "deletedAt" IS NULL'),
        {"id": department_id, "tenant": tenant_id},
    ).first()


def count_owned(conn: Connection, tenant_id: str, table: str, ids: list) -> int:
    return conn.execute(
        text(f'SELECT count(*) FROM {table} WHERE "tenantId" = :tenant'
             ' AND "deletedAt" IS NULL AND id = ANY(CAST(:ids AS uuid[]))'),
        {"tenant": tenant_id, "ids": ids},
    ).scalar_one()


def duplicate_exists(conn: Connection, tenant_id: str, column: str, value: str, exclude):
    return conn.execute(
        text(f'SELECT 1 FROM procedure_catalog WHERE "tenantId" = :tenant AND "deletedAt" IS NULL'
             f" AND {column} = :value AND id IS DISTINCT FROM CAST(:exclude AS uuid) LIMIT 1"),
        {"tenant": tenant_id, "value": value, "exclude": exclude},
    ).first()


def _binds(values: dict) -> tuple[list[str], dict]:
    params = {k: json.dumps(v) if k in JSON else v for k, v in values.items()}
    placeholders = [
        f"CAST(:{k} AS uuid[])" if k in ARRAYS
        else f"CAST(:{k} AS jsonb)" if k in JSON else f":{k}"
        for k in values
    ]
    return placeholders, params


def update(conn: Connection, tenant_id: str, procedure_id: str, values: dict) -> None:
    placeholders, params = _binds(values)
    assignments = ", ".join(f'"{k}" = {p}' for k, p in zip(values, placeholders))
    conn.execute(
        text(f'UPDATE procedure_catalog SET {assignments}, "updatedAt" = now()'
             ' WHERE id = :_id AND "tenantId" = :_tenant'),
        {**params, "_id": procedure_id, "_tenant": tenant_id},
    )


def insert(conn: Connection, values: dict) -> str:
    placeholders, params = _binds(values)
    columns = ", ".join(f'"{key}"' for key in values)
    return str(conn.execute(
        text(f"INSERT INTO procedure_catalog ({columns})"
             f" VALUES ({', '.join(placeholders)}) RETURNING id"),
        params,
    ).scalar_one())


def soft_delete(conn: Connection, tenant_id: str, procedure_id: str) -> None:
    conn.execute(
        text('UPDATE procedure_catalog SET "deletedAt" = now(), "updatedAt" = now()'
             ' WHERE id = :id AND "tenantId" = :tenant'),
        {"id": procedure_id, "tenant": tenant_id},
    )

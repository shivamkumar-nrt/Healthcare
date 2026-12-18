"""Procedure packages data access (all SQL for the module)."""

import json

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import paginate
from app.modules.procedure_packages.entity.procedure_packages_entity import PAGINATION, SCOPED, SELECT, SOURCE


def find(conn: Connection, tenant_id: str, package_id: str):
    return conn.execute(
        text(f"SELECT {SELECT} FROM {SOURCE} WHERE {SCOPED} AND k.id = :id"),
        {"tenant": tenant_id, "id": package_id},
    ).mappings().first()


def paginate_packages(conn: Connection, query: dict, where: list, params: dict):
    return paginate(
        conn, query, PAGINATION, select=SELECT, source=SOURCE, where=where, params=params,
    )


def find_all(conn: Connection, where: list, params: dict):
    return conn.execute(
        text(f"SELECT {SELECT} FROM {SOURCE} WHERE {' AND '.join(where)}"), params
    ).mappings().all()


def department_exists(conn: Connection, tenant_id: str, department_id: str):
    return conn.execute(
        text('SELECT 1 FROM departments WHERE id = :id AND "tenantId" = :tenant'
             ' AND "deletedAt" IS NULL'),
        {"id": department_id, "tenant": tenant_id},
    ).first()


def duplicate_exists(conn: Connection, tenant_id: str, column: str, value: str, exclude):
    return conn.execute(
        text('SELECT 1 FROM procedure_packages WHERE "tenantId" = :tenant'
             f' AND "deletedAt" IS NULL AND {column} = :value'
             " AND id IS DISTINCT FROM CAST(:exclude AS uuid) LIMIT 1"),
        {"tenant": tenant_id, "value": value, "exclude": exclude},
    ).first()


def active_procedures(conn: Connection, tenant_id: str, ids: list[str]):
    return conn.execute(
        text(
            'SELECT id, code, name, "baseCost", "gstPercent", "taxTreatment", "priceIncludesGst"'
            ' FROM procedure_catalog WHERE "tenantId" = :tenant AND "deletedAt" IS NULL'
            ' AND "isActive" = true AND id = ANY(CAST(:ids AS uuid[]))'
        ),
        {"tenant": tenant_id, "ids": ids},
    ).mappings().all()


def insert(conn: Connection, values: dict) -> str:
    params = values | {"procedures": json.dumps(values["procedures"])}
    columns = ", ".join(f'"{key}"' for key in values)
    binds = ", ".join(
        "CAST(:procedures AS jsonb)" if key == "procedures" else f":{key}" for key in values
    )
    return str(conn.execute(
        text(f"INSERT INTO procedure_packages ({columns}) VALUES ({binds}) RETURNING id"),
        params,
    ).scalar_one())


def update(conn: Connection, tenant_id: str, package_id: str, values: dict) -> None:
    params = values | {"procedures": json.dumps(values["procedures"])}
    assignments = ", ".join(
        f'"{k}" = CAST(:{k} AS jsonb)' if k == "procedures" else f'"{k}" = :{k}'
        for k in values
    )
    conn.execute(
        text(f'UPDATE procedure_packages SET {assignments}, "updatedAt" = now()'
             ' WHERE id = :_id AND "tenantId" = :_tenant'),
        {**params, "_id": package_id, "_tenant": tenant_id},
    )


def soft_delete(conn: Connection, tenant_id: str, package_id: str) -> None:
    conn.execute(
        text('UPDATE procedure_packages SET "deletedAt" = now(), "updatedAt" = now()'
             ' WHERE id = :id AND "tenantId" = :tenant'),
        {"id": package_id, "tenant": tenant_id},
    )

"""All SQL for the document repository. Receives an open connection; owns no transactions."""

import json

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import Config, paginate
from app.modules.document_repository.entity.document_repository_entity import JSON_COLUMNS, LOGS, TEMPLATES


def _cast(name: str) -> str:
    if name in JSON_COLUMNS:
        return f"CAST(:{name} AS jsonb)"
    return f"CAST(:{name} AS text[])" if name in ("tags", "placeholders") else f":{name}"


def _bound(values: dict) -> dict:
    return {k: json.dumps(v) if k in JSON_COLUMNS and v is not None else v
            for k, v in values.items()}


def page(conn: Connection, table: str, config: Config, query: dict, tenant_id, extra=(),
         params: dict | None = None) -> tuple:
    return paginate(
        conn, query, config, select="*", source=table,
        where=['"tenantId" = :tenant', '"deletedAt" IS NULL', *extra],
        params={"tenant": tenant_id, **(params or {})})


def insert(conn: Connection, table: str, values: dict) -> dict:
    columns = ", ".join(f'"{k}"' for k in values)
    slots = ", ".join(_cast(k) for k in values)
    return dict(conn.execute(
        text(f"INSERT INTO {table} ({columns}) VALUES ({slots}) RETURNING *"),
        _bound(values)).mappings().one())


def write(conn: Connection, table: str, row_id, changes: dict) -> dict:
    assignments = ", ".join(f'"{k}" = {_cast(k)}' for k in changes)
    return dict(conn.execute(
        text(f"UPDATE {table} SET {assignments} WHERE id = :_id RETURNING *"),
        {**_bound(changes), "_id": row_id}).mappings().one())


def find_row(conn: Connection, table: str, row_id, tenant_id):
    # A malformed id fails in the database (500), as NestJS has no UUID pipe here.
    return conn.execute(text(
        f'SELECT * FROM {table} WHERE id = :id AND "tenantId" = :t AND "deletedAt" IS NULL'),
        {"id": row_id, "t": tenant_id}).mappings().first()


def soft_delete(conn: Connection, table: str, row_id) -> None:
    conn.execute(text(
        f'UPDATE {table} SET "deletedAt" = now(), "updatedAt" = now() WHERE id = :id'),
        {"id": row_id})


def find_patient(conn: Connection, patient_id, tenant_id):
    return conn.execute(text(
        'SELECT p.* FROM patients p JOIN patient_tenant_links l ON l."patientId" = p.id'
        ' AND l."tenantId" = :t AND l."deletedAt" IS NULL'
        ' WHERE p.id = :p AND p."deletedAt" IS NULL LIMIT 1'),
        {"p": patient_id, "t": tenant_id}).mappings().first()


def branding(conn: Connection, tenant_id):
    return conn.execute(text(
        'SELECT * FROM branding_settings WHERE "tenantId" = :t AND "deletedAt" IS NULL'),
        {"t": tenant_id}).mappings().first()


def most_used_template_ids(conn: Connection, tenant_id) -> list[str]:
    return [str(v) for v in conn.execute(text(
        f'SELECT "templateId" FROM {LOGS} WHERE "tenantId" = :t AND "deletedAt" IS NULL'
        ' GROUP BY "templateId" ORDER BY COUNT(id) DESC LIMIT 5'), {"t": tenant_id}).scalars()]


def templates_by_ids(conn: Connection, ids: list[str]) -> dict:
    return {str(row["id"]): row for row in conn.execute(text(
        f"SELECT * FROM {TEMPLATES} WHERE id = ANY(CAST(:ids AS uuid[]))"
        ' AND "deletedAt" IS NULL'), {"ids": ids}).mappings()}


def recent_logs(conn: Connection, tenant_id) -> list:
    return conn.execute(text(
        f'SELECT * FROM {LOGS} WHERE "tenantId" = :t AND "deletedAt" IS NULL'
        ' ORDER BY "transmittedAt" DESC LIMIT 5'), {"t": tenant_id}).mappings().all()

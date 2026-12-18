"""Claims desk SQL."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.core import insurance_workflow as workflow
from app.core.insurance import attach, load


def load_row(conn: Connection, table: str, row_id, tenant_id: str | None = None) -> dict | None:
    return load(conn, table, row_id, tenant_id)


def insert_row(conn: Connection, table: str, values: dict) -> str:
    return workflow.insert(conn, table, values)


def save_row(conn: Connection, user, table: str, row_id: str, values: dict) -> None:
    workflow.save(conn, user, table, row_id, values)


def attach_relations(conn: Connection, row: dict, relations: dict) -> dict:
    return attach(conn, row, relations)


def claim_id_for_discharge(conn: Connection, discharge_id, tenant_id: str):
    return conn.execute(
        text('SELECT id FROM cashless_claims WHERE "dischargeAuthorizationId" = :id'
             ' AND "tenantId" = :tenant AND "deletedAt" IS NULL LIMIT 1'),
        {"id": discharge_id, "tenant": tenant_id}).scalar()

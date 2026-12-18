"""All SQL for the POS invoice PDF and send. Receives an open connection."""

from datetime import UTC, datetime

from sqlalchemy.engine import Connection

from app.core.pharmacy_common import fetch_one, find, insert
from app.modules.pharmacy_pos_invoice.entity.pharmacy_pos_invoice_entity import (
    BRANCHES_TABLE, COMMUNICATIONS_TABLE, SALES_TABLE,
)


def find_sale(conn: Connection, tenant_id: str, sale_id: str):
    return find(conn, SALES_TABLE, tenant_id, sale_id)


def clinic_name_row(conn: Connection, tenant_id: str):
    return fetch_one(conn, 'SELECT name FROM tenants WHERE id = :t AND "deletedAt" IS NULL',
                     t=tenant_id)


def branding_row(conn: Connection, tenant_id: str):
    return fetch_one(conn, 'SELECT * FROM branding_settings WHERE "tenantId" = :t'
                           ' AND "deletedAt" IS NULL LIMIT 1', t=tenant_id)


def find_branch(conn: Connection, tenant_id: str, branch_id):
    return find(conn, BRANCHES_TABLE, tenant_id, branch_id)


def sale_for_send(conn: Connection, tenant_id: str, sale_id: str):
    return fetch_one(conn, f'SELECT * FROM {SALES_TABLE} WHERE id = :i AND "tenantId" = :t'
                           ' AND "deletedAt" IS NULL', i=sale_id, t=tenant_id)


def patient_row(conn: Connection, patient_id):
    return fetch_one(conn, 'SELECT * FROM patients WHERE id = :i AND "deletedAt" IS NULL',
                     i=patient_id)


def insert_communication(conn: Connection, values: dict) -> None:
    insert(conn, COMMUNICATIONS_TABLE, values)

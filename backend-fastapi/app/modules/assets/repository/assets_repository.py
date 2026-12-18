"""All SQL for assets. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection


def tenant_id_by_slug(conn: Connection, slug: str):
    return conn.execute(text(
        'SELECT id FROM tenants WHERE slug = :s AND "deletedAt" IS NULL'), {"s": slug}).scalar()


def patient_linked(conn: Connection, patient_id, tenant_id: str):
    return conn.execute(text(
        'SELECT 1 FROM patient_tenant_links WHERE "patientId" = :p AND "tenantId" = :t'
        ' AND "deletedAt" IS NULL'), {"p": patient_id, "t": tenant_id}).first()

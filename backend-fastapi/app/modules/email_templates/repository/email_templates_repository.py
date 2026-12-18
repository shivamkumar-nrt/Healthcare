"""All SQL for email templates. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import paginate
from app.modules.email_templates.entity.email_templates_entity import PAGINATION, SELECT
from app.modules.settings.entity import general
from app.modules.settings.repository import base


def find_row(conn: Connection, tenant_id, template_id: str):
    return conn.execute(text(
        f"SELECT {SELECT} FROM email_templates t WHERE t.id = :id"
        ' AND t."tenantId" = :tenant AND t."deletedAt" IS NULL'),
        {"id": template_id, "tenant": tenant_id}).mappings().first()


def paginate_templates(conn: Connection, query: dict, tenant_id):
    return paginate(
        conn, query, PAGINATION, select=SELECT, source="email_templates t",
        where=['t."tenantId" = :tenant', 't."deletedAt" IS NULL'],
        params={"tenant": tenant_id},
    )


def deactivate(conn: Connection, tenant_id, identifier: str) -> None:
    conn.execute(text(
        'UPDATE email_templates SET "isActive" = false, "updatedAt" = now()'
        ' WHERE "tenantId" = :tenant AND identifier = :identifier AND "isActive"'),
        {"tenant": tenant_id, "identifier": identifier})


def insert(conn: Connection, values: dict):
    names = ", ".join(f'"{c}"' for c in values)
    marks = ", ".join(f":{c}" for c in values)
    return conn.execute(text(
        f"INSERT INTO email_templates ({names}) VALUES ({marks}) RETURNING id"),
        values).scalar_one()


def loaded_stamp(conn: Connection, template_id: str):
    """updatedAt as the driver hands it to JavaScript, which keeps milliseconds only."""
    return conn.execute(text(
        "SELECT date_trunc('milliseconds', \"updatedAt\") FROM email_templates WHERE id = :id"),
        {"id": template_id}).scalar_one()


def update(conn: Connection, template_id: str, values: dict, stamp) -> None:
    sets = ", ".join(f'"{c}" = :{c}' for c in values)
    conn.execute(text(
        f'UPDATE email_templates SET {sets}, "updatedAt" = :stamp WHERE id = :id'),
        {**values, "stamp": stamp, "id": template_id})


def soft_delete(conn: Connection, template_id: str) -> None:
    conn.execute(text(
        'UPDATE email_templates SET "deletedAt" = now(), "updatedAt" = now()'
        " WHERE id = :id"), {"id": template_id})


def branding_row(conn: Connection, tenant_id: str):
    return base.get_or_create(conn, general.TABLE, tenant_id)

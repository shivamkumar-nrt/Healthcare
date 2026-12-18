"""All SQL for the bookable-provider directory."""

from sqlalchemy import text
from sqlalchemy.engine import Connection


def consultation_types(conn: Connection, tenant_id: str, user_ids: list) -> list:
    return conn.execute(
        text('SELECT id, "userId", name, duration, "durationUnit", amount'
             ' FROM staff_consultation_types WHERE "tenantId" = :tenant'
             ' AND "userId" = ANY(CAST(:users AS uuid[])) AND "deletedAt" IS NULL'
             ' ORDER BY "sortOrder" ASC'),
        {"tenant": tenant_id, "users": user_ids},
    ).mappings().all()

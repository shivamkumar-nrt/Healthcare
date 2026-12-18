"""All SQL for the audit log. Receives an open connection; owns no transactions."""

from sqlalchemy import bindparam, text
from sqlalchemy.engine import Connection


def recent_logs(conn: Connection, tenant_id: str) -> list:
    return conn.execute(
        text('SELECT * FROM activity_logs WHERE "tenantId" = :tenant'
             ' ORDER BY "createdAt" DESC LIMIT 200'), {"tenant": tenant_id},
    ).mappings().all()


def actors_by_id(conn: Connection, tenant_id: str, ids: list) -> list:
    if not ids:
        return []
    return conn.execute(
        text('SELECT u.id, u.email, r.name AS role, p."firstName", p."lastName" FROM users u'
             ' LEFT JOIN roles r ON r.id = u."roleId" AND r."deletedAt" IS NULL'
             ' LEFT JOIN user_profiles p ON p."userId" = u.id AND p."deletedAt" IS NULL'
             ' WHERE u.id IN :ids AND u."tenantId" = :tenant AND u."deletedAt" IS NULL')
        .bindparams(bindparam("ids", expanding=True)),
        {"ids": ids, "tenant": tenant_id},
    ).mappings().all()

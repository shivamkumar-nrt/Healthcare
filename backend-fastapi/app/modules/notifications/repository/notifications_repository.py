"""All SQL for notifications. Receives an open connection; owns no transactions."""

from datetime import datetime

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import paginate
from app.modules.notifications.entity.notifications_entity import OWN, PAGINATION, SELECT

_INSERT = text(
    'INSERT INTO notifications (title, message, type, "entityType", "entityId", "actionLabel",'
    ' "actionUrl", "userId", "tenantId") VALUES (:title, :message, :type, :entityType, :entityId,'
    " :actionLabel, :actionUrl, :userId, :tenantId)")


def find_own(conn: Connection, params: dict, notification_id: str):
    return conn.execute(text(
        f"SELECT {SELECT} FROM notifications WHERE id = :id AND {OWN}"),
        {**params, "id": notification_id}).mappings().first()


def paginate_own(conn: Connection, query: dict, params: dict):
    return paginate(
        conn, query, PAGINATION, select=SELECT, source="notifications",
        where=[OWN], params=params,
    )


def count_unread(conn: Connection, params: dict) -> int:
    return conn.execute(text(
        f'SELECT count(*) FROM notifications WHERE {OWN} AND "readAt" IS NULL'),
        params).scalar_one()


def mark_read(conn: Connection, notification_id: str):
    return conn.execute(text(
        f'UPDATE notifications SET "readAt" = :now WHERE id = :id RETURNING {SELECT}'),
        {"now": datetime.now(), "id": notification_id}).mappings().one()


def mark_all_read(conn: Connection, params: dict) -> int:
    return conn.execute(text(
        'UPDATE notifications SET "readAt" = :now, "updatedAt" = now()'
        f' WHERE {OWN} AND "readAt" IS NULL'), {**params, "now": datetime.now()}
    ).rowcount


def soft_delete(conn: Connection, notification_id: str) -> None:
    conn.execute(text(
        'UPDATE notifications SET "deletedAt" = now(), "updatedAt" = now() WHERE id = :id'),
        {"id": notification_id})


def insert(conn: Connection, payload: dict) -> None:
    conn.execute(_INSERT, payload)


def users_at_branch(conn: Connection, tenant_id, user_ids: list[str], branch_id: str) -> list[str]:
    """Users assigned to the branch, or to none at all."""
    return [str(v) for v in conn.execute(text(
        'SELECT u.id FROM users u LEFT JOIN user_branch_assignments a ON a."userId" = u.id'
        ' AND a."tenantId" = :t WHERE u.id = ANY(CAST(:ids AS uuid[])) AND u."deletedAt" IS NULL'
        ' GROUP BY u.id HAVING bool_or(a."branchId" = CAST(:b AS uuid)) OR count(a.id) = 0'),
        {"t": tenant_id, "ids": user_ids, "b": branch_id}).scalars()]


def doctor_ids(conn: Connection, tenant_id, user_ids: list[str], patterns: list[str]) -> set[str]:
    return {str(v) for v in conn.execute(text(
        'SELECT u.id FROM users u JOIN roles r ON r.id = u."roleId" AND r."deletedAt" IS NULL'
        ' WHERE u."tenantId" = :t AND u.id = ANY(CAST(:ids AS uuid[])) AND u."deletedAt" IS NULL'
        " AND lower(coalesce(r.name, '')) LIKE ANY(:patterns)"),
        {"t": tenant_id, "ids": user_ids, "patterns": patterns}).scalars()}


def mark_entity_read(conn: Connection, user_id: str, entity_type: str, entity_id: str) -> list:
    return conn.execute(text(
        'UPDATE notifications SET "readAt" = localtimestamp, "updatedAt" = now()'
        ' WHERE "userId" = :u AND "entityType" = :et AND "entityId" = :e AND "readAt" IS NULL'
        ' AND "deletedAt" IS NULL RETURNING id, "tenantId"'),
        {"u": user_id, "et": entity_type, "e": entity_id}).all()

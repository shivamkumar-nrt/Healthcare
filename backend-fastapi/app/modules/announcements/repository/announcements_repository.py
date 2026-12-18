"""All SQL for announcements. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import paginate
from app.modules.announcements.entity.announcements_entity import COLUMNS, PAGINATION, SELECT


def find(conn: Connection, tenant_id, announcement_id: str):
    return conn.execute(text(
        f'SELECT {SELECT} FROM announcements WHERE id = :id AND "tenantId" = :t'
        ' AND "deletedAt" IS NULL'), {"id": announcement_id, "t": tenant_id}).mappings().first()


def paginate_announcements(conn: Connection, query: dict, tenant_id):
    return paginate(
        conn, query, PAGINATION, select=SELECT, source="announcements",
        where=['"tenantId" = :tenant', '"deletedAt" IS NULL'],
        params={"tenant": tenant_id},
    )


def count_roles(conn: Connection, roles: list, tenant_id) -> int:
    return conn.execute(text(
        'SELECT count(*) FROM roles WHERE id = ANY(CAST(:ids AS uuid[])) AND "tenantId" = :t'
        ' AND "deletedAt" IS NULL'), {"ids": roles, "t": tenant_id}).scalar_one()


def insert(conn: Connection, values: dict, tenant_id):
    names = ", ".join(f'"{c}"' for c in COLUMNS)
    marks = ", ".join(
        "CAST(:targetRoleIds AS uuid[])" if c == "targetRoleIds" else f":{c}" for c in COLUMNS)
    return conn.execute(text(
        f'INSERT INTO announcements ({names}, "tenantId", "viewsCount")'
        f" VALUES ({marks}, :tenant, 0) RETURNING {SELECT}"),
        {**values, "tenant": tenant_id}).mappings().one()


def recipients(conn: Connection, tenant_id, audience: str, role_ids) -> list[str]:
    condition, params = "", {"t": tenant_id}
    if audience in ("admins", "tenants"):
        condition = ' AND "userType" = :kind'
        params["kind"] = "ADMIN" if audience == "admins" else "TENANT"
    elif audience != "all_users":
        if not role_ids:
            return []
        condition = ' AND "roleId" = ANY(CAST(:roles AS uuid[]))'
        params["roles"] = [str(v) for v in role_ids]
    return [str(v) for v in conn.execute(text(
        'SELECT id FROM users WHERE "tenantId" = :t AND "isActive" AND "deletedAt" IS NULL'
        + condition), params).scalars()]


def active_tenant_ids(conn: Connection, requested) -> list[str]:
    sql = ('SELECT id FROM tenants WHERE status = \'active\' AND lower(slug) <> \'admin\''
           ' AND "deletedAt" IS NULL')
    if requested:
        sql += " AND id = ANY(CAST(:ids AS uuid[]))"
    return [str(v) for v in conn.execute(text(sql), {"ids": requested}).scalars()]


def update(conn: Connection, changed: list, values: dict, announcement_id: str):
    sets = ", ".join(
        f'"{c}" = CAST(:{c} AS uuid[])' if c == "targetRoleIds" else f'"{c}" = :{c}'
        for c in changed)
    return conn.execute(text(
        f"UPDATE announcements SET {sets} WHERE id = :id RETURNING {SELECT}"),
        {**values, "id": announcement_id}).mappings().one()


def soft_delete(conn: Connection, tenant_id, announcement_id: str) -> int:
    return conn.execute(text(
        'UPDATE announcements SET "deletedAt" = now(), "updatedAt" = now()'
        ' WHERE id = :id AND "tenantId" = :t AND "deletedAt" IS NULL'),
        {"id": announcement_id, "t": tenant_id}).rowcount

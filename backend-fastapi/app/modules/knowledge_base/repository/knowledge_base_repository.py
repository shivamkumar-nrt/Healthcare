"""All SQL for knowledge base articles. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import paginate
from app.modules.knowledge_base.entity.knowledge_base_entity import PAGINATION, SELECT, TABLE


def paginate_all(conn: Connection, query: dict, where: list[str], tenant_id):
    return paginate(
        conn, query, PAGINATION, select=SELECT, source=f"{TABLE} a",
        where=where, params={"tenant": tenant_id},
    )


def find_one(conn: Connection, scope: list[str], article_id: str, tenant_id):
    return conn.execute(text(
        f"SELECT {SELECT} FROM {TABLE} a WHERE a.id = :id AND "
        + " AND ".join(scope)), {"id": article_id, "tenant": tenant_id}).mappings().first()


def add_feedback(conn: Connection, article_id: str, helpful: bool) -> dict:
    column = '"helpfulCount"' if helpful else '"notHelpfulCount"'
    return conn.execute(text(
        f"UPDATE {TABLE} SET {column} = {column} + 1 WHERE id = :id"
        ' RETURNING "helpfulCount", "notHelpfulCount"'), {"id": article_id}).mappings().one()


def find_author(conn: Connection, user_id, tenant_id):
    return conn.execute(text(
        'SELECT u.id, u.email, p."firstName", p."lastName" FROM users u'
        ' LEFT JOIN user_profiles p ON p."userId" = u.id AND p."deletedAt" IS NULL'
        ' WHERE u.id = :id AND u."tenantId" = :t AND u."deletedAt" IS NULL'),
        {"id": user_id, "t": tenant_id}).mappings().first()


def insert(conn: Connection, values: dict):
    names = ", ".join(f'"{c}"' for c in values)
    marks = ", ".join(f":{c}" for c in values)
    return conn.execute(text(
        f"INSERT INTO {TABLE} ({names}) VALUES ({marks}) RETURNING id"),
        values).scalar_one()


def update(conn: Connection, article_id: str, values: dict, changed: list[str]) -> None:
    sets = ", ".join(f'"{c}" = :{c}' for c in changed)
    conn.execute(text(f"UPDATE {TABLE} SET {sets} WHERE id = :id"),
                 {**values, "id": article_id})


def soft_delete(conn: Connection, article_id: str) -> None:
    conn.execute(text(
        f'UPDATE {TABLE} SET "deletedAt" = now(), "updatedAt" = now()'
        " WHERE id = :id"), {"id": article_id})

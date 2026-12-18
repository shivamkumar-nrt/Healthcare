"""All SQL for the procedure-room master options."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import paginate
from app.modules.procedure_rooms.entity.procedure_rooms_masters_entity import CONFIG, SCOPED, SELECT


def has_category(conn: Connection, tenant_id: str, category: str) -> bool:
    params = {"tenant": tenant_id, "category": category}
    return conn.execute(text(
        'SELECT 1 FROM procedure_room_master_options WHERE "tenantId" = :tenant'
        " AND category = :category LIMIT 1"), params).first() is not None


def insert_default(conn: Connection, tenant_id: str, category: str, name: str, sort: int) -> None:
    conn.execute(text(
        'INSERT INTO procedure_room_master_options ("tenantId", category, name,'
        ' description, "isActive", "sortOrder") VALUES (:tenant, :category, :name,'
        " NULL, true, :sort) ON CONFLICT DO NOTHING"),
        {"tenant": tenant_id, "category": category, "name": name, "sort": sort})


def active_names(conn: Connection, tenant_id: str) -> list:
    return list(conn.execute(text(
        "SELECT category, name FROM procedure_room_master_options"
        f' WHERE {SCOPED} AND "isActive" = true'), {"tenant": tenant_id}))


def paginate_options(conn: Connection, query: dict, tenant_id: str, category: str):
    return paginate(
        conn, query, CONFIG, select=SELECT, source="procedure_room_master_options",
        where=[SCOPED, "category = :category"],
        params={"tenant": tenant_id, "category": category})


def grouped_rows(conn: Connection, tenant_id: str, active_only: bool) -> list:
    active = ' AND "isActive" = true' if active_only else ""
    return conn.execute(text(
        f"SELECT {SELECT} FROM procedure_room_master_options WHERE {SCOPED}{active}"
        ' ORDER BY category, "sortOrder", name'), {"tenant": tenant_id}).mappings().all()


def find_by_name(conn: Connection, tenant_id: str, category: str, name: str,
                 exclude: str | None):
    return conn.execute(text(
        f"SELECT id FROM procedure_room_master_options WHERE {SCOPED} AND category = :category"
        " AND LOWER(name) = :name AND id IS DISTINCT FROM CAST(:exclude AS uuid) LIMIT 1"),
        {"tenant": tenant_id, "category": category, "name": name,
         "exclude": exclude}).first()


def find_one(conn: Connection, tenant_id: str, category: str, option_id: str):
    return conn.execute(text(
        f"SELECT {SELECT} FROM procedure_room_master_options WHERE {SCOPED}"
        " AND category = :category AND id = :id"),
        {"tenant": tenant_id, "category": category, "id": option_id}).mappings().first()


def soft_delete(conn: Connection, option_id: str) -> None:
    conn.execute(text(
        'UPDATE procedure_room_master_options SET "deletedAt" = now(), "updatedAt" = now()'
        " WHERE id = :id"), {"id": option_id})


def id_by_name(conn: Connection, tenant_id: str, category: str, name: str):
    return conn.execute(text(
        f"SELECT id FROM procedure_room_master_options WHERE {SCOPED}"
        " AND category = :category AND LOWER(name) = :name LIMIT 1"),
        {"tenant": tenant_id, "category": category, "name": name}).scalar()

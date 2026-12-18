"""All SQL for procedure rooms."""

import json

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import paginate
from app.modules.procedure_rooms.entity.procedure_rooms_rooms_entity import JSON_COLUMNS, PAGINATION, SCOPED, SELECT, SOURCE


def find(conn: Connection, tenant_id: str, room_id: str):
    return conn.execute(
        text(f"SELECT {SELECT} FROM {SOURCE} WHERE {SCOPED} AND r.id = :id"),
        {"tenant": tenant_id, "id": room_id}).mappings().first()


def calendar_colors(conn: Connection, tenant_id: str):
    return conn.execute(text(
        'SELECT "calendarColors" FROM appearance_settings WHERE "tenantId" = :tenant'
        ' AND "deletedAt" IS NULL LIMIT 1'), {"tenant": tenant_id}).scalar()


def paginate_rooms(conn: Connection, query: dict, where: list, params: dict):
    return paginate(conn, query, PAGINATION, select=SELECT, source=SOURCE,
                    where=where, params=params)


def status_rows(conn: Connection, tenant_id: str) -> list:
    return conn.execute(text(
        'SELECT status, "isActive" FROM procedure_rooms WHERE "tenantId" = :tenant'
        ' AND "deletedAt" IS NULL'), {"tenant": tenant_id}).mappings().all()


def count_today_cases(conn: Connection, tenant_id: str, day: str) -> int:
    return conn.execute(text(
        'SELECT count(*) FROM procedure_scheduled_cases WHERE "tenantId" = :tenant'
        ' AND "deletedAt" IS NULL AND "scheduledDate" = :day'
        " AND status::text NOT IN ('Cancelled', 'Not Available')"
        ' AND ("roomId" IS NOT NULL OR "roomLabel" IS NOT NULL)'),
        {"tenant": tenant_id, "day": day}).scalar_one()


def schedule_rooms(conn: Connection, where: list, params: dict) -> list:
    return conn.execute(text(
        f"SELECT {SELECT} FROM {SOURCE} WHERE {' AND '.join(where)} ORDER BY r.name"),
        params).mappings().all()


def bind(values: dict) -> dict:
    return {k: json.dumps(v) if k in JSON_COLUMNS else v for k, v in values.items()}


def update_columns(conn: Connection, room_id, changed: dict) -> None:
    sets = ", ".join(f'"{k}" = CAST(:{k} AS jsonb)' if k in JSON_COLUMNS else f'"{k}" = :{k}'
                     for k in changed)
    conn.execute(text(f'UPDATE procedure_rooms SET {sets}, "updatedAt" = now()'
                      " WHERE id = :_id"), {**bind(changed), "_id": room_id})


def count_active_equipment(conn: Connection, tenant_id: str, ids: list) -> int:
    return conn.execute(text(
        'SELECT count(*) FROM procedure_equipment_assets WHERE "tenantId" = :tenant'
        ' AND "deletedAt" IS NULL AND "isActive" = true AND id = ANY(CAST(:ids AS uuid[]))'),
        {"tenant": tenant_id, "ids": ids}).scalar_one()


def exists_value(conn: Connection, tenant_id: str, column: str, value: str, exclude) -> bool:
    return conn.execute(text(
        'SELECT 1 FROM procedure_rooms WHERE "tenantId" = :tenant AND "deletedAt" IS NULL'
        f" AND {column} = :value AND id IS DISTINCT FROM CAST(:exclude AS uuid) LIMIT 1"),
        {"tenant": tenant_id, "value": value, "exclude": exclude}).first() is not None


def relabel_cases(conn: Connection, tenant_id: str, room_id, name: str, previous: str) -> None:
    conn.execute(text(
        'UPDATE procedure_scheduled_cases SET "roomLabel" = :name, "updatedAt" = now()'
        ' WHERE "tenantId" = :tenant AND "deletedAt" IS NULL AND ("roomId" = :id'
        ' OR ("roomId" IS NULL AND "roomLabel" = :previous))'
        ' AND "roomLabel" IS DISTINCT FROM :name'),
        {"name": name, "tenant": tenant_id, "id": room_id, "previous": previous})


def has_upcoming_cases(conn: Connection, params: dict) -> bool:
    return conn.execute(text(
        'SELECT 1 FROM procedure_scheduled_cases WHERE "tenantId" = :tenant'
        ' AND "deletedAt" IS NULL AND "scheduledDate" >= :today'
        " AND status::text NOT IN ('Cancelled', 'Not Available', 'Checked Out')"
        ' AND ("roomId" = :id OR ("roomId" IS NULL AND "roomLabel" = :name)) LIMIT 1'),
        params).first() is not None


def beds_in_use(conn: Connection, params: dict) -> list:
    return conn.execute(text(
        'SELECT "bedNumber" FROM hospital_beds WHERE "tenantId" = :tenant AND "roomId" = :id'
        " AND \"deletedAt\" IS NULL AND status IN ('Occupied', 'Reserved')"
        ' ORDER BY "bedNumber"'), params).scalars().all()


def soft_delete(conn: Connection, params: dict) -> None:
    conn.execute(text('UPDATE procedure_rooms SET "deletedAt" = now(), "updatedAt" = now()'
                      " WHERE id = :id"), params)

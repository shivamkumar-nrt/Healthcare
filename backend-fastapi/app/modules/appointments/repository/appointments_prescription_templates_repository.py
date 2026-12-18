"""SQL for prescription templates."""

from sqlalchemy import text

from app.common.pipes.pagination import paginate
from app.modules.appointments.entity.appointments_prescription_templates_entity import (
    PAGINATION, SCOPED, SELECT, SOURCE, VISIBLE)


def template_row(conn, tenant_id: str, template_id: str):
    return conn.execute(
        text(f"SELECT {SELECT} FROM {SOURCE} WHERE {SCOPED} AND t.id = :id"),
        {"tenant": tenant_id, "id": template_id},
    ).mappings().first()


def appointment_doctor(conn, tenant_id: str, appointment_id: str):
    return conn.execute(
        text('SELECT "doctorId" FROM appointments WHERE id = :id AND "tenantId" = :tenant'
             ' AND "deletedAt" IS NULL'),
        {"id": appointment_id, "tenant": tenant_id},
    ).first()


def active_visible(conn, tenant_id: str, doctor):
    return conn.execute(
        text(f'SELECT {SELECT} FROM {SOURCE} WHERE {SCOPED} AND t."isActive" = true'
             f' AND {VISIBLE} ORDER BY t."lastUsedAt" DESC NULLS LAST, t.name ASC'),
        {"tenant": tenant_id, "doctor": doctor},
    ).mappings().all()


def visible_id(conn, tenant_id: str, template_id: str, doctor):
    return conn.execute(
        text(f"SELECT t.id FROM prescription_templates t WHERE {SCOPED} AND t.id = :id"
             f" AND {VISIBLE}"),
        {"tenant": tenant_id, "id": template_id, "doctor": doctor},
    ).scalar()


def touch_used(conn, template_id, tenant_id: str) -> None:
    conn.execute(
        text('UPDATE prescription_templates SET "lastUsedAt" = now(), "updatedAt" = now()'
             ' WHERE id = :id AND "tenantId" = :tenant'),
        {"id": template_id, "tenant": tenant_id},
    )


def page(conn, query: dict, where: list, params: dict):
    return paginate(conn, query, PAGINATION, select=SELECT, source=SOURCE, where=where,
                    params=params)


def name_clash(conn, tenant_id: str, clean: dict, exclude: str | None):
    sql = (f"SELECT t.name FROM prescription_templates t WHERE {SCOPED}"
           " AND LOWER(t.name) = LOWER(:name)"
           ' AND t."doctorId" IS NOT DISTINCT FROM CAST(:doctor AS uuid)')
    if exclude:
        sql += " AND t.id != CAST(:id AS uuid)"
    return conn.execute(
        text(sql),
        {"tenant": tenant_id, "name": clean["name"], "doctor": clean["doctorId"], "id": exclude},
    ).first()


def count_for_doctor(conn, tenant_id: str, doctor_id):
    return conn.execute(
        text(f"SELECT count(*) FROM prescription_templates t WHERE {SCOPED}"
             ' AND t."doctorId" IS NOT DISTINCT FROM CAST(:doctor AS uuid)'),
        {"tenant": tenant_id, "doctor": doctor_id},
    ).scalar_one()


def insert_template(conn, params: dict) -> str:
    return str(conn.execute(
        text('INSERT INTO prescription_templates ("tenantId", "doctorId", name, "isActive",'
             ' items, diagnoses, "generalInstructions") VALUES (:tenant, :doctorId, :name,'
             " :isActive, CAST(:items AS jsonb), CAST(:diagnoses AS jsonb),"
             " :generalInstructions) RETURNING id"),
        params,
    ).scalar_one())


def template_basic(conn, tenant_id: str, template_id: str):
    return conn.execute(
        text('SELECT t.id, t.name, t."doctorId", t.items, t.diagnoses'
             f" FROM prescription_templates t WHERE {SCOPED} AND t.id = :id"),
        {"tenant": tenant_id, "id": template_id},
    ).mappings().first()


def update_template(conn, params: dict) -> None:
    conn.execute(
        text('UPDATE prescription_templates SET name = :name, "doctorId" = :doctorId,'
             ' "isActive" = :isActive, items = CAST(:items AS jsonb),'
             ' diagnoses = CAST(:diagnoses AS jsonb),'
             ' "generalInstructions" = :generalInstructions, "updatedAt" = now()'
             ' WHERE id = :id AND "tenantId" = :tenant AND (name, "doctorId", "isActive",'
             ' items, diagnoses, "generalInstructions") IS DISTINCT FROM'
             " (CAST(:name AS varchar), CAST(:doctorId AS uuid), CAST(:isActive AS boolean),"
             " CAST(:items AS jsonb), CAST(:diagnoses AS jsonb),"
             " CAST(:generalInstructions AS text))"),
        params,
    )


def soft_delete(conn, template_id: str, tenant_id: str) -> None:
    conn.execute(
        text('UPDATE prescription_templates SET "deletedAt" = now(), "updatedAt" = now()'
             ' WHERE id = :id AND "tenantId" = :tenant'),
        {"id": template_id, "tenant": tenant_id},
    )

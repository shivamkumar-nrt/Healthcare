"""All SQL for patient records. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import paginate
from app.modules.patients.entity.patients_entity import FIND, LINKED, LIST_CONFIG


def find_row(conn: Connection, patient_id: str, tenant_id: str):
    return conn.execute(text(FIND), {"id": patient_id, "tenant": tenant_id}).mappings().first()


def family_rows(conn: Connection, phone: str, tenant_id: str) -> list:
    return conn.execute(
        text(f'SELECT p.* FROM {LINKED} WHERE p."normalizedPhone" = :phone'
             ' AND p."deletedAt" IS NULL ORDER BY p."createdAt" ASC'),
        {"phone": phone, "tenant": tenant_id}).mappings().all()


def email_owner(conn: Connection, email: str):
    return conn.execute(
        text('SELECT id, "fullName", "patientNumber" FROM patients'
             ' WHERE "normalizedEmail" = :email AND "deletedAt" IS NULL'),
        {"email": email}).mappings().first()


def clinic_status_rows(conn: Connection, ids: list[str], tenant_id: str):
    return conn.execute(
        text('SELECT "patientId", status FROM patient_tenant_links WHERE "tenantId" = :t'
             ' AND "patientId" = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL'),
        {"t": tenant_id, "ids": ids})


def active_branch_names(conn: Connection, tenant_id: str) -> list:
    return conn.execute(
        text('SELECT name FROM branches WHERE "tenantId" = :t AND "isActive" = true'
             ' AND "deletedAt" IS NULL LIMIT 2'), {"t": tenant_id}).scalars().all()


def branch_name(conn: Connection, branch_id, tenant_id: str):
    return conn.execute(
        text('SELECT name FROM branches WHERE id = :id AND "tenantId" = :t'
             ' AND "deletedAt" IS NULL'), {"id": branch_id, "t": tenant_id}).scalar()


def paginate_patients(conn: Connection, query: dict, where: list, params: dict, order_first):
    return paginate(
        conn, query, LIST_CONFIG, select="p.*", source=LINKED, where=where, params=params,
        order_first=order_first)


def visit_stat_rows(conn: Connection, params: dict):
    return conn.execute(
        text(
            'SELECT "patientId", to_char(MAX("appointmentDate") FILTER (WHERE status = ANY(:last)),'
            " 'YYYY-MM-DD') AS last, COUNT(id) FILTER (WHERE status = ANY(:counted)) AS total,"
            ' to_char(MIN("appointmentDate") FILTER (WHERE status = ANY(:upcoming)'
            ' AND "appointmentDate" >= CAST(:today AS date)), \'YYYY-MM-DD\') AS next'
            ' FROM appointments WHERE "tenantId" = :t AND "patientId" = ANY(CAST(:ids AS uuid[]))'
            ' AND "deletedAt" IS NULL GROUP BY "patientId"'),
        params)


def staff_name_parts(conn: Connection, user_id):
    return conn.execute(
        text('SELECT "firstName", "lastName" FROM user_profiles'
             ' WHERE "userId" = :u AND "deletedAt" IS NULL'), {"u": user_id}).first()


def insert(conn: Connection, table: str, values: dict) -> str:
    names = ", ".join(f'"{key}"' for key in values)
    binds = ", ".join(f":{key}" for key in values)
    return str(conn.execute(
        text(f"INSERT INTO {table} ({names}) VALUES ({binds}) RETURNING id"), values).scalar_one())


def update(conn: Connection, table: str, row_id, values: dict) -> None:
    sets = ", ".join(f'"{key}" = :{key}' for key in values)
    conn.execute(text(f'UPDATE {table} SET {sets}, "updatedAt" = now() WHERE id = :_id'),
                 {**values, "_id": row_id})


def find_link(conn: Connection, patient_id: str, tenant_id: str):
    return conn.execute(
        text('SELECT id, "updatedBy" FROM patient_tenant_links WHERE "patientId" = :p'
             ' AND "tenantId" = :t AND "deletedAt" IS NULL'),
        {"p": patient_id, "t": tenant_id}).mappings().first()


def set_link_status(conn: Connection, key: dict, status: str) -> None:
    conn.execute(
        text('UPDATE patient_tenant_links SET status = :s, "updatedAt" = now()'
             ' WHERE "patientId" = :p AND "tenantId" = :t'), {**key, "s": status})


def any_active_link(conn: Connection, key: dict):
    return conn.execute(
        text('SELECT 1 FROM patient_tenant_links WHERE "patientId" = :p'
             " AND status = 'ACTIVE' AND \"deletedAt\" IS NULL"), key).first()


def soft_delete_link(conn: Connection, key: dict) -> None:
    conn.execute(
        text('UPDATE patient_tenant_links SET "deletedAt" = now(), "updatedAt" = now()'
             ' WHERE "patientId" = :p AND "tenantId" = :t AND "deletedAt" IS NULL'), key)


def any_link_left(conn: Connection, key: dict):
    return conn.execute(
        text('SELECT 1 FROM patient_tenant_links WHERE "patientId" = :p'
             ' AND "deletedAt" IS NULL'), key).first()


def soft_delete_patient(conn: Connection, key: dict) -> None:
    conn.execute(
        text('UPDATE patients SET "deletedAt" = now(), "updatedAt" = now()'
             " WHERE id = :p"), key)

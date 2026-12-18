"""All SQL for departments. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import paginate
from app.modules.departments.entity.departments_entity import PAGINATION, SCOPED, SELECT, TABLE


def find_all(conn: Connection, tenant_id: str, extra: str = "", **params) -> list:
    return conn.execute(
        text(f"SELECT {SELECT} FROM {TABLE} d WHERE {SCOPED}{extra}"),
        {"tenant": tenant_id, **params},
    ).mappings().all()


def paginate_all(conn: Connection, tenant_id: str, query: dict):
    return paginate(
        conn, query, PAGINATION, select=SELECT, source=f"{TABLE} d",
        where=[SCOPED], params={"tenant": tenant_id},
    )


def count_staff(conn: Connection, department_id) -> int:
    return conn.execute(
        text('SELECT count(*) FROM user_profiles WHERE "departmentId" = :id AND "deletedAt" IS NULL'),
        {"id": department_id},
    ).scalar_one()


def doctor_role_id(conn: Connection, tenant_id: str):
    return conn.execute(
        text("SELECT id FROM roles WHERE \"tenantId\" = :tenant AND name = 'Doctor'"
             ' AND "deletedAt" IS NULL LIMIT 1'),
        {"tenant": tenant_id},
    ).scalar()


def count_doctors(conn: Connection, tenant_id: str, department_id, role_id) -> int:
    return conn.execute(
        text(
            'SELECT count(*) FROM users u JOIN user_profiles p ON p."userId" = u.id'
            ' AND p."deletedAt" IS NULL WHERE u."tenantId" = :tenant AND u."deletedAt" IS NULL'
            ' AND p."departmentId" = :id AND u."roleId" = :role'
        ),
        {"tenant": tenant_id, "id": department_id, "role": role_id},
    ).scalar_one()


def insert(conn: Connection, values: dict):
    return conn.execute(
        text(
            'INSERT INTO departments ("tenantId", name, code, type, description,'
            ' "headDoctorName", floor, extension, "isActive") VALUES (:tenant, :name, :code,'
            " :type, :description, :headDoctorName, :floor, :extension, :isActive) RETURNING id"
        ),
        values,
    ).scalar_one()


def update(conn: Connection, values: dict) -> None:
    conn.execute(
        text(
            "UPDATE departments SET name = :name, code = :code, type = :type,"
            ' description = :description, "headDoctorName" = :headDoctorName,'
            ' floor = :floor, extension = :extension, "isActive" = :isActive,'
            ' "updatedAt" = now() WHERE id = :id AND "tenantId" = :tenant'
        ),
        values,
    )


def delete(conn: Connection, tenant_id: str, department_id: str) -> None:
    conn.execute(
        text('DELETE FROM departments WHERE id = :id AND "tenantId" = :tenant'),
        {"id": department_id, "tenant": tenant_id},
    )

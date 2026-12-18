"""SQL for the doctor pickers."""

from sqlalchemy import text
from sqlalchemy.engine import Connection


def bookable_staff_rows(conn: Connection, where: list[str], params: dict):
    return conn.execute(
        text(
            'SELECT u.id, p."firstName", p."lastName", p.specialization, p."departmentId",'
            ' d.name AS "departmentName", p."branchId", b.name AS "branchName",'
            ' p."consultationFee", p.experience, p.language, p."workingHours" FROM users u'
            ' LEFT JOIN roles r ON r.id = u."roleId" AND r."deletedAt" IS NULL'
            ' LEFT JOIN user_profiles p ON p."userId" = u.id AND p."deletedAt" IS NULL'
            ' LEFT JOIN departments d ON d.id = p."departmentId" AND d."deletedAt" IS NULL'
            ' LEFT JOIN branches b ON b.id = p."branchId" AND b."deletedAt" IS NULL'
            f' WHERE {" AND ".join(where)} ORDER BY p."firstName" ASC, p."lastName" ASC'
        ),
        params,
    ).mappings().all()


def calendar_colors(conn: Connection, tenant_id: str):
    return conn.execute(
        text('SELECT "calendarColors" FROM appearance_settings WHERE "tenantId" = :tenant'
             ' AND "deletedAt" IS NULL LIMIT 1'),
        {"tenant": tenant_id},
    ).scalar()

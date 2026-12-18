"""All SQL for procedure sittings and bookings. Receives an open connection; owns no
transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.common.pipes.pagination import paginate
from app.modules.procedure_workflow.entity.procedure_workflow_entity import (
    CONFIG, JSON, LIVE, SELECT, SOURCE,
)


def one(conn: Connection, table: str, tenant_id: str, row_id, extra: str = ""):
    return conn.execute(text(
        f'SELECT * FROM {table} WHERE id = :id AND "tenantId" = :tenant AND {LIVE}{extra}'),
        {"id": row_id, "tenant": tenant_id}).mappings().first()


def find_case_row(conn: Connection, tenant_id: str, case_id: str):
    return conn.execute(text(
        f"SELECT {SELECT} FROM {SOURCE} WHERE c.id = :id AND c.\"tenantId\" = :tenant"
        ' AND c."deletedAt" IS NULL'), {"id": case_id, "tenant": tenant_id}).mappings().first()


def sibling_appointments(conn: Connection, tenant_id: str, groups: list) -> list:
    return conn.execute(text(
        'SELECT id, "bookingGroupId", "visitType", status FROM appointments WHERE'
        ' "tenantId" = :tenant AND "bookingGroupId" = ANY(CAST(:ids AS uuid[])) AND'
        f' {LIVE} ORDER BY "createdAt"'), {"tenant": tenant_id, "ids": groups}).all()


def paginate_cases(conn: Connection, tenant_id: str, query: dict, where: list, params: dict):
    return paginate(
        conn, query, CONFIG, select=SELECT, source=SOURCE,
        where=['c."tenantId" = :tenant', 'c."deletedAt" IS NULL', *where],
        params={"tenant": tenant_id, **params})


def patient_linked(conn: Connection, tenant_id: str, patient_id) -> bool:
    return conn.execute(text(
        'SELECT 1 FROM patient_tenant_links l JOIN patients p ON p.id = l."patientId" AND'
        ' p."deletedAt" IS NULL WHERE l."patientId" = :id AND l."tenantId" = :tenant AND'
        ' l."deletedAt" IS NULL'), {"id": patient_id, "tenant": tenant_id}).first() is not None


def tenant_doctor_exists(conn: Connection, tenant_id: str, doctor_id) -> bool:
    return conn.execute(text(
        'SELECT 1 FROM users WHERE id = :id AND "tenantId" = :tenant AND "userType"::text ='
        f" 'TENANT' AND {LIVE}"), {"id": doctor_id, "tenant": tenant_id}).first() is not None


def doctor_role_and_branch(conn: Connection, tenant_id: str, doctor_id):
    return conn.execute(text(
        'SELECT r.name AS role, p."branchId" FROM users u LEFT JOIN roles r ON r.id = u."roleId"'
        ' AND r."deletedAt" IS NULL LEFT JOIN user_profiles p ON p."userId" = u.id AND'
        ' p."deletedAt" IS NULL WHERE u.id = :id AND u."tenantId" = :tenant AND'
        ' u."deletedAt" IS NULL'), {"id": doctor_id, "tenant": tenant_id}).first()


def branch_assigned(conn: Connection, tenant_id: str, doctor_id, branch_id) -> bool:
    return conn.execute(text(
        'SELECT 1 FROM user_branch_assignments WHERE "tenantId" = :tenant AND "userId" = :user'
        f' AND "branchId" = :branch AND {LIVE}'),
        {"tenant": tenant_id, "user": doctor_id, "branch": branch_id}).first() is not None


def catalog_procedure(conn: Connection, procedure_id):
    return conn.execute(
        text(f"SELECT * FROM procedure_catalog WHERE id = :id AND {LIVE}"),
        {"id": procedure_id}).mappings().first()


def update_case_columns(conn: Connection, changed: dict, case_id) -> None:
    sets = ", ".join(f'"{k}" = CAST(:{k} AS jsonb)' if k in JSON else f'"{k}" = :{k}'
                     for k in changed)
    conn.execute(text(f'UPDATE procedure_scheduled_cases SET {sets}, "updatedAt" = now()'
                      " WHERE id = :_id"), {**changed, "_id": case_id})


def case_row(conn: Connection, tenant_id: str, case_id: str):
    return conn.execute(text(
        'SELECT * FROM procedure_scheduled_cases WHERE id = :id AND "tenantId" = :tenant AND'
        f" {LIVE}"), {"id": case_id, "tenant": tenant_id}).mappings().first()


def set_checked_out(conn: Connection, case_id: str) -> None:
    conn.execute(text(
        "UPDATE procedure_scheduled_cases SET status = 'Checked Out' WHERE id = :id"),
        {"id": case_id})


def booking_row(conn: Connection, tenant_id: str, booking_id: str):
    return conn.execute(text(
        'SELECT k.*, pt."fullName" AS "patientName", du.email AS "doctorEmail",'
        ' dp.id AS "doctorProfile", dp."firstName" AS "doctorFirst",'
        ' dp."lastName" AS "doctorLast", b.name AS "branchName", p.name AS "procedureName",'
        ' pk.name AS "packageName" FROM procedure_bookings k'
        ' LEFT JOIN patients pt ON pt.id = k."patientId" AND pt."deletedAt" IS NULL'
        ' LEFT JOIN users du ON du.id = k."doctorId" AND du."deletedAt" IS NULL'
        ' LEFT JOIN user_profiles dp ON dp."userId" = du.id AND dp."deletedAt" IS NULL'
        ' LEFT JOIN branches b ON b.id = k."branchId" AND b."deletedAt" IS NULL'
        ' LEFT JOIN procedure_catalog p ON p.id = k."procedureId" AND p."deletedAt" IS NULL'
        ' LEFT JOIN procedure_packages pk ON pk.id = k."packageId" AND pk."deletedAt" IS NULL'
        ' WHERE k.id = :id AND k."tenantId" = :tenant AND k."deletedAt" IS NULL'),
        {"id": booking_id, "tenant": tenant_id}).mappings().first()


def booking_cases(conn: Connection, tenant_id: str, booking_id: str):
    return conn.execute(text(
        f'SELECT {SELECT} FROM {SOURCE} WHERE c."tenantId" = :tenant AND'
        ' c."procedureBookingId" = :id AND c."deletedAt" IS NULL'
        ' ORDER BY c."packageItemIndex", c."scheduledTime", c."createdAt"'),
        {"tenant": tenant_id, "id": booking_id}).mappings()


def department_name(conn: Connection, department_id):
    return conn.execute(text(f"SELECT name FROM departments WHERE id = :id AND {LIVE}"),
                        {"id": department_id}).scalar()


def consultation_fee(conn: Connection, doctor_id):
    return conn.execute(text(
        f'SELECT "consultationFee" FROM user_profiles WHERE "userId" = :user AND {LIVE} LIMIT 1'),
        {"user": doctor_id}).scalar()


def active_catalogs(conn: Connection, tenant_id: str, ids: list) -> dict:
    return {str(r["id"]): r for r in conn.execute(text(
        'SELECT * FROM procedure_catalog WHERE id = ANY(CAST(:ids AS uuid[])) AND "tenantId" ='
        f' :tenant AND "isActive" = true AND {LIVE}'),
        {"ids": ids, "tenant": tenant_id}).mappings()}


def doctor_schedules(conn: Connection, tenant_id: str, doctor, branch, department) -> list:
    return conn.execute(text(
        'SELECT * FROM schedules WHERE "tenantId" = :tenant AND "doctorId" = :doctor AND'
        f' "branchId" = :branch AND "isArchived" = false AND {LIVE}'
        + (' AND "departmentId" = :department' if department else "")),
        {"tenant": tenant_id, "doctor": doctor, "branch": branch,
         "department": department}).mappings().all()


def on_leave(conn: Connection, tenant_id: str, doctor, day: str) -> bool:
    return conn.execute(text(
        'SELECT 1 FROM schedule_leave_requests WHERE "tenantId" = :tenant AND "doctorId" ='
        " :doctor AND status::text IN ('Pending', 'Approved') AND \"deletedAt\" IS NULL AND"
        ' "startDate" <= :day AND "endDate" >= :day LIMIT 1'),
        {"tenant": tenant_id, "doctor": doctor, "day": day}).first() is not None


def schedule_sessions(conn: Connection, schedule_id) -> list:
    return [dict(s) for s in conn.execute(text(
        f'SELECT * FROM schedule_sessions WHERE "scheduleId" = :id AND {LIVE}'),
        {"id": schedule_id}).mappings()]


def session_breaks(conn: Connection, session_id):
    return conn.execute(text(
        'SELECT * FROM schedule_session_breaks WHERE "sessionId" = :id AND'
        f" {LIVE}"), {"id": session_id}).mappings().all()


def appointments_taken(conn: Connection, tenant_id: str, doctor, day: str, statuses: list,
                       end: str, start: str) -> int:
    return conn.execute(text(
        'SELECT count(*) FROM appointments WHERE "tenantId" = :tenant AND "doctorId" ='
        ' :doctor AND "appointmentDate" = :day AND status::text = ANY(:statuses) AND'
        f' {LIVE} AND "startTime" < :end AND "endTime" > :start'),
        {"tenant": tenant_id, "doctor": doctor, "day": day,
         "statuses": statuses, "end": end, "start": start}).scalar_one()


def master_row(conn: Connection, table: str, tenant_id: str, row_id):
    """withDeleted: the row whether or not it was removed."""
    return conn.execute(text(
        f'SELECT * FROM {table} WHERE id = :id AND "tenantId" = :tenant'),
        {"id": row_id, "tenant": tenant_id}).mappings().first()

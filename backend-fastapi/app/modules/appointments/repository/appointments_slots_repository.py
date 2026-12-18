"""SQL for doctor schedules, leave, holidays and slot occupancy."""

from sqlalchemy import text

from app.modules.appointments.repository import appointments_repository as db


def staff_with_role(conn, tenant_id: str, doctor_id: str) -> dict | None:
    return db.one(conn, 'SELECT u.id, r.name AS role FROM users u LEFT JOIN roles r'
                        ' ON r.id = u."roleId" AND r."deletedAt" IS NULL WHERE u.id = :id'
                        ' AND u."tenantId" = :tenant AND u."deletedAt" IS NULL',
                  {"id": doctor_id, "tenant": tenant_id})


def branch_assignment(conn, doctor_id: str, branch_id: str) -> dict | None:
    return db.one(conn, 'SELECT 1 AS ok FROM user_branch_assignments WHERE "userId" = :id'
                        ' AND "branchId" = :branch AND "deletedAt" IS NULL',
                  {"id": doctor_id, "branch": branch_id})


def profile_branch(conn, doctor_id: str) -> dict | None:
    return db.one(conn, 'SELECT "branchId" FROM user_profiles WHERE "userId" = :id'
                        ' AND "deletedAt" IS NULL', {"id": doctor_id})


def active_staff(conn, tenant_id: str, doctor_id: str) -> dict | None:
    return db.one(conn, 'SELECT id FROM users WHERE id = :id AND "tenantId" = :tenant'
                        ' AND "userType" = \'TENANT\' AND "isActive" AND "deletedAt" IS NULL',
                  {"id": doctor_id, "tenant": tenant_id})


def role_name(conn, role_id: str) -> dict | None:
    return db.one(conn, 'SELECT name FROM roles WHERE id = :id AND "deletedAt" IS NULL',
                  {"id": role_id})


def active_row(conn, tenant_id: str, table: str, row_id: str) -> dict | None:
    return db.one(conn, f'SELECT * FROM {table} WHERE id = :id AND "tenantId" = :tenant'
                        ' AND "isActive" AND "deletedAt" IS NULL',
                  {"id": row_id, "tenant": tenant_id})


def schedule_of(conn, tenant_id: str, doctor_id: str, branch_id: str) -> dict | None:
    return db.one(conn, 'SELECT * FROM schedules WHERE "tenantId" = :tenant AND "doctorId" ='
                        ' :doctor AND "branchId" = :branch AND NOT "isArchived"'
                        ' AND "deletedAt" IS NULL LIMIT 1',
                  {"tenant": tenant_id, "doctor": doctor_id, "branch": branch_id})


def schedule_sessions(conn, schedule_id) -> list[dict]:
    return db.rows(conn, 'SELECT * FROM schedule_sessions WHERE "scheduleId" = :id'
                         ' AND "deletedAt" IS NULL ORDER BY "createdAt", id',
                   {"id": schedule_id})


def leave_hit(conn, tenant_id: str, doctor_id: str, day: str) -> dict | None:
    return db.one(
        conn, 'SELECT 1 AS ok FROM schedule_leave_requests WHERE "tenantId" = :tenant'
              ' AND "doctorId" = :doctor AND status::text IN (\'Pending\', \'Approved\')'
              ' AND "deletedAt" IS NULL AND "startDate" <= :day AND "endDate" >= :day LIMIT 1',
        {"tenant": tenant_id, "doctor": doctor_id, "day": day})


def holiday_hit(conn, tenant_id: str, branch_id: str, day: str) -> dict | None:
    projected = ('(("startDate" + make_interval(years => EXTRACT(YEAR FROM CAST(:day AS date))::int'
                 ' - EXTRACT(YEAR FROM "startDate")::int + shift.years))::date)')
    return db.one(
        conn, 'SELECT 1 AS ok FROM clinic_holidays WHERE "tenantId" = :tenant'
              ' AND ("branchId" IS NULL OR "branchId" = :branch) AND "isActive"'
              ' AND "deletedAt" IS NULL AND CASE WHEN "repeatsAnnually" THEN EXISTS ('
              f"SELECT 1 FROM (VALUES (-1), (0)) AS shift(years) WHERE {projected} >= \"startDate\""
              f" AND {projected} <= CAST(:day AS date)"
              f' AND {projected} + ("endDate" - "startDate") >= CAST(:day AS date))'
              ' ELSE "startDate" <= CAST(:day AS date) AND "endDate" >= CAST(:day AS date)'
              " END LIMIT 1",
        {"tenant": tenant_id, "branch": branch_id, "day": day})


def lock_slot(conn, key: str) -> None:
    conn.execute(text("SELECT pg_advisory_xact_lock(hashtext(:key))"), {"key": key})


def slot_count(conn, params: dict, excluded: str):
    return db.one(
        conn, 'SELECT count(*) AS n FROM appointments WHERE "tenantId" = :tenant'
              ' AND "appointmentDate" = :day AND "doctorId" = :doctor AND "startTime" < :end'
              ' AND "endTime" > :start AND status::text IN :active AND "deletedAt" IS NULL'
              + excluded, params)["n"]


def booked_appointments(conn, params: dict, excluded: str) -> list[dict]:
    return db.rows(
        conn, 'SELECT "startTime", "endTime" FROM appointments WHERE "tenantId" = :tenant'
              ' AND "doctorId" = :doctor AND "appointmentDate" = :day AND status::text IN :active'
              ' AND "deletedAt" IS NULL' + excluded, params)


def booked_procedures(conn, params: dict) -> list[dict]:
    return db.rows(
        conn, 'SELECT sc."scheduledTime" AS start, COALESCE(sc."durationMinutes",'
              ' pc."estimatedDurationMinutes", 0) AS minutes FROM procedure_scheduled_cases sc'
              ' LEFT JOIN procedure_catalog pc ON pc.id = sc."procedureId" WHERE'
              ' sc."tenantId" = :tenant AND sc."consultantId" = :doctor AND'
              ' sc."scheduledDate" = :day AND sc."deletedAt" IS NULL'
              " AND sc.status::text NOT IN ('Cancelled', 'Not Available')", params)

"""All SQL for bookings, staff timings and slot checks."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

# Sittings that are cancelled, or whose patient never came, hold nothing.
NOT_FREE_CASE = "sc.status::text NOT IN ('Cancelled', 'Not Available')"


def clinic_timezone(conn: Connection, tenant_id: str):
    return conn.execute(text(
        'SELECT timezone FROM branding_settings WHERE "tenantId" = :tenant'
        ' AND "deletedAt" IS NULL LIMIT 1'), {"tenant": tenant_id}).scalar()


def is_clinic_closed(conn: Connection, tenant_id: str, branch_id: str, day: str) -> bool:
    """The clinic-holiday rule, annual recurrence included (holiday-recurrence.sql.ts)."""
    projected = (
        '(holiday."startDate" + make_interval(years => EXTRACT(YEAR FROM CAST(:day AS date))::int'
        ' - EXTRACT(YEAR FROM holiday."startDate")::int + shift.years))::date')
    return conn.execute(text(
        'SELECT 1 FROM clinic_holidays holiday WHERE holiday."tenantId" = :tenant'
        ' AND (holiday."branchId" IS NULL OR holiday."branchId" = :branch)'
        ' AND holiday."isActive" = true AND holiday."deletedAt" IS NULL AND (CASE'
        ' WHEN holiday."repeatsAnnually" THEN EXISTS (SELECT 1 FROM (VALUES (-1), (0))'
        f' AS shift(years) WHERE {projected} >= holiday."startDate"'
        f" AND {projected} <= CAST(:day AS date)"
        f' AND {projected} + (holiday."endDate" - holiday."startDate") >= CAST(:day AS date))'
        ' ELSE holiday."startDate" <= CAST(:day AS date)'
        ' AND holiday."endDate" >= CAST(:day AS date) END) LIMIT 1'),
        {"tenant": tenant_id, "branch": branch_id, "day": day}).first() is not None


def room_cases(conn: Connection, tenant_id: str, day: str, ids: list, names: list) -> list:
    return conn.execute(text(
        'SELECT sc.id, sc."roomId", sc."roomLabel", sc."procedureId", sc."patientId",'
        ' sc."doctorId", sc."scheduledDate", sc."scheduledTime", sc.status::text AS status,'
        ' room.name AS "roomName", pc.name AS "procedureName",'
        ' pc."estimatedDurationMinutes" AS duration, p."fullName" AS "patientName",'
        ' u.email, up.id AS profile, up."firstName", up."lastName"'
        " FROM procedure_scheduled_cases sc"
        ' LEFT JOIN patients p ON p.id = sc."patientId" AND p."deletedAt" IS NULL'
        ' LEFT JOIN users u ON u.id = sc."doctorId" AND u."deletedAt" IS NULL'
        ' LEFT JOIN user_profiles up ON up."userId" = u.id AND up."deletedAt" IS NULL'
        ' LEFT JOIN procedure_catalog pc ON pc.id = sc."procedureId" AND pc."deletedAt" IS NULL'
        ' LEFT JOIN procedure_rooms room ON room.id = sc."roomId" AND room."deletedAt" IS NULL'
        ' WHERE sc."tenantId" = :tenant AND sc."deletedAt" IS NULL'
        f' AND sc."scheduledDate" = :day AND {NOT_FREE_CASE}'
        ' AND (sc."roomId" = ANY(CAST(:ids AS uuid[]))'
        ' OR (sc."roomId" IS NULL AND sc."roomLabel" = ANY(:names)))'
        ' ORDER BY sc."scheduledTime"'),
        {"tenant": tenant_id, "day": day, "ids": ids, "names": names}).mappings().all()


def is_on_leave(conn: Connection, tenant_id: str, staff_id: str, day: str) -> bool:
    return conn.execute(text(
        'SELECT 1 FROM schedule_leave_requests WHERE "tenantId" = :tenant AND "doctorId" = :staff'
        " AND status = 'Approved' AND \"deletedAt\" IS NULL AND \"startDate\" <= :day"
        ' AND "endDate" >= :day LIMIT 1'),
        {"tenant": tenant_id, "staff": staff_id, "day": day}).first() is not None


def schedule_sessions(conn: Connection, tenant_id: str, staff_id: str,
                      branch_id: str | None) -> list:
    branch = ' AND s."branchId" = :branch' if branch_id else ""
    return conn.execute(text(
        'SELECT s."createdAt" AS anchor, ss.id AS session, ss.day, ss.type, ss.status,'
        ' ss."startTime", ss."endTime", ss.frequency, b."startTime" AS "breakStart",'
        ' b."endTime" AS "breakEnd" FROM schedules s'
        ' JOIN schedule_sessions ss ON ss."scheduleId" = s.id AND ss."deletedAt" IS NULL'
        ' LEFT JOIN schedule_session_breaks b ON b."sessionId" = ss.id AND b."deletedAt" IS NULL'
        ' WHERE s."tenantId" = :tenant AND s."doctorId" = :staff AND s."isArchived" = false'
        f' AND s."deletedAt" IS NULL{branch}'),
        {"tenant": tenant_id, "staff": staff_id, "branch": branch_id}).mappings().all()


def appointment_times(conn: Connection, tenant_id: str, staff_id: str, day: str,
                      statuses: list) -> list:
    return list(conn.execute(text(
        'SELECT id, "startTime", "endTime" FROM appointments WHERE "tenantId" = :tenant'
        ' AND "doctorId" = :staff AND "appointmentDate" = :day AND "deletedAt" IS NULL'
        " AND status::text = ANY(:statuses)"),
        {"tenant": tenant_id, "staff": staff_id, "day": day, "statuses": statuses}))


def case_times(conn: Connection, tenant_id: str, staff_id: str, day: str) -> list:
    return list(conn.execute(text(
        'SELECT sc.id, sc."scheduledTime", sc."durationMinutes", pc."estimatedDurationMinutes"'
        " FROM procedure_scheduled_cases sc LEFT JOIN procedure_catalog pc"
        ' ON pc.id = sc."procedureId" AND pc."deletedAt" IS NULL'
        ' WHERE sc."tenantId" = :tenant AND (sc."doctorId" = :staff'
        ' OR sc."consultantId" = :staff) AND sc."scheduledDate" = :day'
        f' AND sc."deletedAt" IS NULL AND {NOT_FREE_CASE}'),
        {"tenant": tenant_id, "staff": staff_id, "day": day}))


def find_room(conn: Connection, tenant_id: str, room_id: str):
    return conn.execute(text(
        'SELECT * FROM procedure_rooms WHERE id = :id AND "tenantId" = :tenant'
        ' AND "deletedAt" IS NULL'), {"id": room_id, "tenant": tenant_id}).mappings().first()

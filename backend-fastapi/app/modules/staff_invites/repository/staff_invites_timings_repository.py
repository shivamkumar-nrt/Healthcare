"""All SQL for staff consultation schedules. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection


def find_active_schedule(conn: Connection, tenant_id: str, user_id: str, branch_id):
    return conn.execute(
        text('SELECT id, "departmentId" FROM schedules WHERE "tenantId" = :tenant'
             ' AND "doctorId" = :user AND "branchId" = :branch AND "isArchived" = false'
             ' AND "deletedAt" IS NULL LIMIT 1'),
        {"tenant": tenant_id, "user": user_id, "branch": branch_id},
    ).mappings().first()


def archive_schedule(conn: Connection, schedule_id) -> None:
    conn.execute(text('UPDATE schedules SET "isArchived" = true, "updatedAt" = now()'
                      " WHERE id = :id"), {"id": schedule_id})


def set_department(conn: Connection, schedule_id, department_id) -> None:
    conn.execute(text('UPDATE schedules SET "departmentId" = :department, "updatedAt" = now()'
                      " WHERE id = :id"), {"department": department_id, "id": schedule_id})


def insert_schedule(conn: Connection, tenant_id: str, user_id: str, department_id, branch_id):
    return conn.execute(
        text('INSERT INTO schedules ("tenantId", "doctorId", "departmentId", "branchId",'
             ' "isArchived") VALUES (:tenant, :user, :department, :branch, false)'
             " RETURNING id"),
        {"tenant": tenant_id, "user": user_id, "department": department_id,
         "branch": branch_id},
    ).scalar_one()


def clear_sessions(conn: Connection, schedule_id) -> None:
    conn.execute(text("DELETE FROM schedule_sessions WHERE \"scheduleId\" = :id"
                      " AND type IN ('OPD', 'Procedure')"), {"id": schedule_id})


def insert_session(conn: Connection, values: dict):
    return conn.execute(
        text('INSERT INTO schedule_sessions ("scheduleId", day, "startTime", "endTime", type,'
             ' "slotDuration", "maxPatientsPerSlot", status, frequency, "sortOrder") VALUES'
             " (:schedule, :day, :start, :end, :type, :slot, :patients, 'active',"
             " :frequency, :order) RETURNING id"),
        values,
    ).scalar_one()


def insert_break(conn: Connection, values: dict) -> None:
    conn.execute(
        text('INSERT INTO schedule_session_breaks ("sessionId", type, "startTime",'
             ' "endTime", note, "sortOrder") VALUES (:session, :type, :startTime,'
             " :endTime, :note, :order)"),
        values)

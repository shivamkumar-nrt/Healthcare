"""All SQL for the weekly timings (the Schedules module's own tables)."""

from sqlalchemy import text
from sqlalchemy.engine import Connection


def active_schedule_id(conn: Connection, tenant_id: str, user_id: str, branch_id):
    return conn.execute(
        text('SELECT id FROM schedules WHERE "tenantId" = :t AND "doctorId" = :u'
             ' AND "branchId" = :b AND "isArchived" = false AND "deletedAt" IS NULL'),
        {"t": tenant_id, "u": user_id, "b": branch_id},
    ).scalar()


def archive_schedule(conn: Connection, schedule_id) -> None:
    conn.execute(text('UPDATE schedules SET "isArchived" = true, "updatedAt" = now()'
                      " WHERE id = :id"), {"id": schedule_id})


def set_department(conn: Connection, schedule_id, department_id: str) -> None:
    conn.execute(text('UPDATE schedules SET "departmentId" = :d, "updatedAt" = now()'
                      " WHERE id = :id"), {"d": department_id, "id": schedule_id})


def insert_schedule(conn: Connection, tenant_id: str, user_id: str, department_id: str,
                    branch_id):
    return conn.execute(
        text('INSERT INTO schedules ("tenantId", "doctorId", "departmentId", "branchId",'
             ' "isArchived") VALUES (:t, :u, :d, :b, false) RETURNING id'),
        {"t": tenant_id, "u": user_id, "d": department_id, "b": branch_id},
    ).scalar_one()


def delete_sessions(conn: Connection, schedule_id) -> None:
    conn.execute(text('DELETE FROM schedule_sessions WHERE "scheduleId" = :id'
                      " AND type IN ('OPD', 'Procedure')"), {"id": schedule_id})


def insert_session(conn: Connection, params: dict):
    return conn.execute(
        text('INSERT INTO schedule_sessions ("scheduleId", day, "startTime", "endTime", type,'
             ' "slotDuration", "maxPatientsPerSlot", status, frequency, "sortOrder") VALUES'
             " (:s, :day, :start, :end, :type, :slot, :patients, 'active', :frequency, :sort)"
             " RETURNING id"),
        params,
    ).scalar_one()


def insert_break(conn: Connection, params: dict) -> None:
    conn.execute(
        text('INSERT INTO schedule_session_breaks ("sessionId", type, "startTime",'
             ' "endTime", note, "sortOrder") VALUES (:s, :type, :startTime, :endTime,'
             " :note, :sort)"), params)


def list_schedules(conn: Connection, tenant_id: str, user_id: str) -> list:
    return conn.execute(
        text('SELECT id, "branchId" FROM schedules WHERE "tenantId" = :t AND "doctorId" = :u'
             ' AND "isArchived" = false AND "deletedAt" IS NULL ORDER BY "createdAt" ASC'),
        {"t": tenant_id, "u": user_id},
    ).all()


def list_sessions(conn: Connection, schedule_id) -> list[dict]:
    return [dict(row) for row in conn.execute(
        text('SELECT id, day, "startTime", "endTime", type, "slotDuration", "maxPatientsPerSlot",'
             ' status, frequency FROM schedule_sessions WHERE "scheduleId" = :s AND type IN'
             " ('OPD', 'Procedure') AND \"deletedAt\" IS NULL"
             ' ORDER BY "sortOrder" ASC, "startTime" ASC'), {"s": schedule_id},
    ).mappings()]


def list_breaks(conn: Connection, session_id) -> list[dict]:
    return [dict(row) for row in conn.execute(
        text('SELECT type, "startTime", "endTime", note FROM schedule_session_breaks'
             ' WHERE "sessionId" = :s AND "deletedAt" IS NULL ORDER BY "sortOrder"'),
        {"s": session_id},
    ).mappings()]

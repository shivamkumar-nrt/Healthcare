"""All SQL for the realtime streams. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.appointments.entity.appointments_entity import LINKED_PATIENT
from app.modules.realtime_streams.entity.realtime_streams_entity import CALENDAR_LIMIT


def calendar_appointment_ids(conn: Connection, tenant: str, date_from: str, date_to: str,
                             scoped, doctor, search: str) -> list:
    """Appointments of a day or range, in the order the calendar draws them."""
    params: dict = {"tenant": tenant, "from": date_from, "to": date_to}
    where = ['a."tenantId" = :tenant', 'a."deletedAt" IS NULL',
             'a."appointmentDate" BETWEEN CAST(:from AS date) AND CAST(:to AS date)']
    if scoped is not None:
        if scoped:
            params["branches"] = scoped
            where.append('a."branchId" = ANY(CAST(:branches AS uuid[]))')
        else:
            where.append("1 = 0")
    if doctor:
        params["doctor"] = doctor
        where.append('a."doctorId" = :doctor')
    if search:
        params["search"] = f"%{search}%"
        where.append('(LOWER(p."fullName") LIKE :search OR LOWER(p."patientNumber") LIKE :search'
                     " OR LOWER(COALESCE(a.reason, '')) LIKE :search)")
    return conn.execute(text(
        f"SELECT a.id FROM appointments a {LINKED_PATIENT} WHERE {' AND '.join(where)}"
        f' ORDER BY a."startTime" ASC, a."createdAt" ASC LIMIT {CALENDAR_LIMIT}'),
        params).mappings().all()


def session_state(conn: Connection, session_id):
    return conn.execute(text(
        'SELECT "revokedAt", "expiresAt" FROM user_sessions WHERE id = :id'),
        {"id": session_id}).mappings().first()

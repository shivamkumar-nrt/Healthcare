"""All SQL for opening a visit for editing and sending its confirmation."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.appointments.repository import appointments_repository as db
from app.modules.booking.entity.booking_entity import LIVE


def find_group(conn: Connection, tenant_id: str, group_id: str):
    return db.one(conn, 'SELECT * FROM booking_groups WHERE id = :id AND "tenantId" = :t'
                        f" AND {LIVE}", {"id": group_id, "t": tenant_id})


def find_patient(conn: Connection, patient_id: str):
    return db.one(conn, f"SELECT * FROM patients WHERE id = :id AND {LIVE}", {"id": patient_id})


def linked_case_id(conn: Connection, tenant_id: str, appointment_id, group):
    match = '"sourceAppointmentId" = :a'
    if group:
        match = f'("bookingGroupId" = :g OR {match})'
    return conn.execute(text(
        f'SELECT id FROM procedure_scheduled_cases WHERE "tenantId" = :t AND {LIVE} AND'
        f" status::text NOT IN ('Cancelled', 'Not Available') AND {match}"
        ' ORDER BY "scheduledDate", "scheduledTime" LIMIT 1'),
        {"t": tenant_id, "a": appointment_id, "g": group}).scalar()


def case_by_id(conn: Connection, case_id):
    return db.one(conn, "SELECT * FROM procedure_scheduled_cases WHERE id = :id",
                  {"id": case_id})


def room_reservation(conn: Connection, tenant_id: str, case_id):
    return conn.execute(text(
        'SELECT "startAt", "endAt" FROM procedure_resource_reservations WHERE "scheduledCaseId"'
        ' = :id AND "tenantId" = :t AND "resourceType"::text = \'Room\' AND status::text ='
        f" 'Active' AND {LIVE} LIMIT 1"), {"id": case_id, "t": tenant_id}).first()


def appointment_lines(conn: Connection, tenant_id: str, appointment_id) -> list:
    return db.rows(
        conn, 'SELECT * FROM appointment_services WHERE "appointmentId" = :id AND'
              f' "tenantId" = :t AND {LIVE} ORDER BY "sortOrder"',
        {"id": appointment_id, "t": tenant_id})

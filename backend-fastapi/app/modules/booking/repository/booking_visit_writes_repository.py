"""All SQL for booking and changing a visit."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.appointments.repository import appointments_repository as db
from app.modules.booking.entity.booking_entity import LIVE


def offered_types(conn: Connection, tenant: str, user_id) -> list:
    return db.rows(conn, 'SELECT * FROM staff_consultation_types WHERE "tenantId" = :tenant'
                         f' AND "userId" = :user AND {LIVE} ORDER BY "sortOrder"',
                   {"tenant": tenant, "user": user_id})


def find_profile(conn: Connection, user_id):
    return db.one(conn, f'SELECT * FROM user_profiles WHERE "userId" = :user AND {LIVE}',
                  {"user": user_id})


def is_consultant(conn: Connection, tenant: str, user_id: str) -> bool:
    return conn.execute(text(
        'SELECT 1 FROM users u JOIN roles r ON r.id = u."roleId" AND r."deletedAt" IS NULL'
        ' WHERE u.id = :user AND u."tenantId" = :tenant AND u."isActive" = true AND'
        ' u."deletedAt" IS NULL AND LOWER(COALESCE(r.name, \'\')) LIKE'
        " '%aesthetic consultant%'"), {"user": user_id, "tenant": tenant}).first() is not None


def patient_linked(conn: Connection, tenant: str, patient_id: str) -> bool:
    return conn.execute(text(
        'SELECT 1 FROM patient_tenant_links WHERE "tenantId" = :tenant AND "patientId" = :id'
        f" AND {LIVE}"), {"tenant": tenant, "id": patient_id}).first() is not None


def find_patient(conn: Connection, patient_id: str):
    return db.one(conn, f"SELECT * FROM patients WHERE id = :id AND {LIVE}", {"id": patient_id})


def clinic_name(conn: Connection, tenant: str):
    return conn.execute(text(f"SELECT name FROM tenants WHERE id = :id AND {LIVE}"),
                        {"id": tenant}).scalar()


def last_reference(conn: Connection, tenant: str, like: str):
    return conn.execute(text(
        'SELECT reference FROM booking_groups WHERE "tenantId" = :tenant AND reference LIKE :like'
        " ORDER BY reference DESC LIMIT 1"), {"tenant": tenant, "like": like}).scalar()


def delete_appointment_services(conn: Connection, tenant: str, appointment_id) -> None:
    conn.execute(text('DELETE FROM appointment_services WHERE "appointmentId" = :id'
                      ' AND "tenantId" = :tenant'), {"id": appointment_id, "tenant": tenant})


def advised_plan(conn: Connection, tenant: str, package_id):
    return db.one(conn, 'SELECT items FROM patient_advised_plans WHERE "patientPackageId" ='
                        f' :id AND "tenantId" = :tenant AND {LIVE} LIMIT 1',
                  {"id": package_id, "tenant": tenant})


def find_patient_package(conn: Connection, tenant: str, patient_id, package_id):
    return db.one(conn, 'SELECT * FROM patient_packages WHERE id = :id AND "tenantId" ='
                        f' :tenant AND "patientId" = :patient AND {LIVE}',
                  {"id": package_id, "tenant": tenant, "patient": patient_id})


def catalog_name(conn: Connection, catalog_id):
    return db.one(conn, "SELECT name FROM procedure_catalog WHERE id = :id AND "
                        f"{LIVE}", {"id": catalog_id})

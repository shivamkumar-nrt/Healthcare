"""SQL for the booking notices (appointment facts and the patient's in-app notification)."""

from sqlalchemy import text
from sqlalchemy.engine import Connection


def facts_row(conn: Connection, appointment_id: str):
    return conn.execute(text(
        'SELECT a."patientId"::text AS patient, a."tenantId"::text AS tenant,'
        ' a."branchId"::text AS branch, a."doctorId"::text AS doctor,'
        ' a."appointmentDate"::text AS day, a."startTime" AS start,'
        ' a."visitType"::text AS "visitType", p.email, p.phone, p."fullName" AS name,'
        ' t.name AS clinic, u.email AS "doctorEmail", up."firstName", up."lastName",'
        ' b.name AS "branchName"'
        ' FROM appointments a'
        ' JOIN patients p ON p.id = a."patientId" AND p."deletedAt" IS NULL'
        ' LEFT JOIN tenants t ON t.id = a."tenantId" AND t."deletedAt" IS NULL'
        ' LEFT JOIN users u ON u.id = a."doctorId" AND u."deletedAt" IS NULL'
        ' LEFT JOIN user_profiles up ON up."userId" = u.id AND up."deletedAt" IS NULL'
        ' LEFT JOIN branches b ON b.id = a."branchId" AND b."deletedAt" IS NULL'
        ' WHERE a.id = :id AND a."deletedAt" IS NULL'), {"id": appointment_id}
    ).mappings().first()


def find_notification(conn: Connection, values: dict):
    return conn.execute(text(
        'SELECT id::text FROM patient_notifications WHERE "patientId" = :patient AND'
        ' "tenantId" = :tenant AND "entityType" = :type AND "entityId" = :entity'
        ' AND "deletedAt" IS NULL LIMIT 1'), values).scalar()


def update_notification(conn: Connection, values: dict) -> None:
    conn.execute(text(
        "UPDATE patient_notifications SET title = :title, message = :message,"
        ' type = :kind, "updatedAt" = now() WHERE id = :id AND (title, message)'
        " IS DISTINCT FROM (:title, :message)"), values)


def insert_notification(conn: Connection, values: dict):
    return conn.execute(text(
        'INSERT INTO patient_notifications ("patientId", "tenantId", title, message, type,'
        ' "entityType", "entityId", "actionLabel", "actionUrl") VALUES (:patient, :tenant,'
        " :title, :message, :kind, :type, :entity, 'View appointment', :url)"
        " RETURNING id::text"), values).scalar_one()

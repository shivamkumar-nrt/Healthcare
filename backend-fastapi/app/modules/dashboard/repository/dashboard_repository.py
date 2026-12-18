"""All SQL for the dashboard overview and the setup guide. Receives an open connection."""

import datetime as dt

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.dashboard.entity.dashboard_entity import COUNTS


def _branch(column: str, branch_id: str | None) -> str:
    return f" AND {column} = :branch" if branch_id else ""


def appointments(conn: Connection, params: dict, branch_id, start: dt.date, end: dt.date) -> list:
    return conn.execute(
        text('SELECT a.id, a."patientId", a."appointmentDate", a."startTime", a.status, a.reason,'
             ' a.notes, a."visitType", a."updatedAt", p."fullName" AS patient, u.id AS "doctorId",'
             ' up."firstName", up."lastName", up.department AS "doctorDepartment",'
             ' up."consultationFee", d.name AS department FROM appointments a'
             ' LEFT JOIN patients p ON p.id = a."patientId" AND p."deletedAt" IS NULL'
             ' LEFT JOIN users u ON u.id = a."doctorId" AND u."deletedAt" IS NULL'
             ' LEFT JOIN user_profiles up ON up."userId" = u.id AND up."deletedAt" IS NULL'
             ' LEFT JOIN departments d ON d.id = a."departmentId" AND d."deletedAt" IS NULL'
             ' WHERE a."tenantId" = :tenant AND a."appointmentDate" BETWEEN :start AND :end'
             ' AND a."deletedAt" IS NULL' + _branch('a."branchId"', branch_id)
             + ' ORDER BY a."appointmentDate" DESC, a."startTime" ASC, a."updatedAt" DESC'),
        {**params, "start": start, "end": end},
    ).mappings().all()


def count_appointment_patients(conn, params, branch_id, start=None, end=None) -> int:
    dated = ' AND a."appointmentDate" BETWEEN :start AND :end' if start else ""
    return conn.execute(
        text('SELECT count(DISTINCT a."patientId") FROM appointments a JOIN patients p'
             ' ON p.id = a."patientId" AND p."deletedAt" IS NULL WHERE a."tenantId" = :tenant'
             ' AND a."deletedAt" IS NULL' + _branch('a."branchId"', branch_id) + dated),
        {**params, "start": start, "end": end},
    ).scalar_one()


def count_links(conn, params, since=None, until=None) -> int:
    dated = ' AND l."createdAt" >= :since AND l."createdAt" < :until' if since else ""
    return conn.execute(
        text('SELECT count(DISTINCT l."patientId") FROM patient_tenant_links l JOIN patients p'
             ' ON p.id = l."patientId" AND p."deletedAt" IS NULL WHERE l."tenantId" = :tenant'
             ' AND l."deletedAt" IS NULL' + dated),
        {**params, "since": since, "until": until},
    ).scalar_one()


def count_staff(conn, params, branch_id, doctors: bool) -> int:
    only_doctors = (
        " AND (LOWER(COALESCE(r.name, '')) LIKE '%doctor%'"
        " OR LOWER(COALESCE(p.designation, '')) LIKE '%doctor%'"
        " OR LOWER(COALESCE(p.\"jobRole\", '')) LIKE '%doctor%'"
        " OR p.specialization IS NOT NULL)") if doctors else ""
    return conn.execute(
        text('SELECT count(DISTINCT u.id) FROM users u LEFT JOIN user_profiles p'
             ' ON p."userId" = u.id AND p."deletedAt" IS NULL LEFT JOIN roles r'
             ' ON r.id = u."roleId" AND r."deletedAt" IS NULL WHERE u."tenantId" = :tenant'
             ' AND u."userType" = \'TENANT\' AND u."deletedAt" IS NULL AND u."isActive" = true'
             + only_doctors + _branch('p."branchId"', branch_id)), params,
    ).scalar_one()


def invoices(conn, params, branch_id, start=None, end=None):
    """(total, due)."""
    dated = ' AND i."invoiceDate" >= :start AND i."invoiceDate" < :end' if start else ""
    return conn.execute(
        text('SELECT COALESCE(SUM(i.total), 0), COALESCE(SUM(i."amountDue"), 0)'
             ' FROM patient_invoices i LEFT JOIN appointments a ON a.id = i."appointmentId"'
             ' AND a."deletedAt" IS NULL WHERE i."tenantId" = :tenant AND i."deletedAt" IS NULL'
             + dated + _branch('a."branchId"', branch_id)),
        {**params, "start": start, "end": end},
    ).one()


def payments(conn, params, branch_id) -> list:
    return conn.execute(
        text('SELECT y.id, y.amount, y."paidAt", i."invoiceNumber", p."fullName" AS patient'
             ' FROM patient_payments y JOIN patient_invoices i ON i.id = y."invoiceId"'
             ' AND i."deletedAt" IS NULL JOIN patients p ON p.id = i."patientId"'
             ' AND p."deletedAt" IS NULL LEFT JOIN appointments a ON a.id = i."appointmentId"'
             ' AND a."deletedAt" IS NULL WHERE y."tenantId" = :tenant AND y.status = \'success\''
             ' AND y."deletedAt" IS NULL' + _branch('a."branchId"', branch_id)
             + ' ORDER BY y."paidAt" DESC, y."updatedAt" DESC LIMIT 7'), params,
    ).mappings().all()


def registrations(conn, params, branch_id) -> list:
    seen_there = (' JOIN appointments a ON a."patientId" = l."patientId" AND a."tenantId" ='
                  ' l."tenantId" AND a."branchId" = :branch AND a."deletedAt" IS NULL') \
        if branch_id else ""
    rows = conn.execute(
        text('SELECT l.id, l."patientId", l."createdAt", p."fullName" AS patient'
             ' FROM patient_tenant_links l JOIN patients p ON p.id = l."patientId"'
             ' AND p."deletedAt" IS NULL' + seen_there + ' WHERE l."tenantId" = :tenant'
             ' AND l."deletedAt" IS NULL ORDER BY l."createdAt" DESC LIMIT 7'), params,
    ).mappings().all()
    # The limit counts joined rows, so a patient with several visits takes several places.
    return list({row["id"]: row for row in rows}.values())


def branch_exists(conn: Connection, params: dict) -> bool:
    return bool(conn.execute(
        text('SELECT 1 FROM branches WHERE id = :branch AND "tenantId" = :tenant'
             ' AND "isActive" = true AND "deletedAt" IS NULL'), params).first())


def setup_counts(conn: Connection, params: dict) -> dict:
    return {key: conn.execute(text(sql), params).scalar_one() for key, sql in COUNTS.items()}


def payment_gateway(conn: Connection, params: dict):
    return conn.execute(
        text('SELECT * FROM payment_gateway_settings WHERE "tenantId" = :tenant'
             ' AND "deletedAt" IS NULL LIMIT 1'), params).mappings().first()


def setup_guide_hidden(conn: Connection, params: dict) -> bool:
    return bool(conn.execute(
        text('SELECT "isSetupGuideHidden" FROM tenants WHERE id = :tenant'
             ' AND "deletedAt" IS NULL'), params).scalar())


def hide_setup_guide(conn: Connection, params: dict) -> None:
    conn.execute(
        text('UPDATE tenants SET "isSetupGuideHidden" = true, "updatedAt" = now()'
             ' WHERE id = :tenant AND "isSetupGuideHidden" = false'), params)

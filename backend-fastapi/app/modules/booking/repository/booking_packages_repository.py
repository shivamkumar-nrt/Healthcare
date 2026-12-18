"""All SQL for patient packages and the pre-booking snapshot."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.booking.entity.booking_entity import PACKAGE_COLUMNS


def patient_linked(conn: Connection, tenant_id: str, patient_id: str) -> bool:
    return conn.execute(
        text('SELECT 1 FROM patient_tenant_links WHERE "tenantId" = :tenant'
             ' AND "patientId" = :patient AND "deletedAt" IS NULL'),
        {"tenant": tenant_id, "patient": patient_id},
    ).first() is not None


def package_templates(conn: Connection, tenant_id: str, ids: list):
    return conn.execute(
        text('SELECT id, procedures FROM procedure_packages WHERE "tenantId" = :tenant'
             ' AND id = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL'),
        {"tenant": tenant_id, "ids": ids},
    ).mappings()


def advised_plans(conn: Connection, tenant_id: str, package_ids: list):
    return conn.execute(
        text('SELECT "patientPackageId", items, "packagePricing" FROM patient_advised_plans'
             ' WHERE "tenantId" = :tenant AND "patientPackageId" = ANY(CAST(:ids AS uuid[]))'
             ' AND "deletedAt" IS NULL'),
        {"tenant": tenant_id, "ids": package_ids},
    ).mappings()


def patient_packages(conn: Connection, tenant_id: str, patient_id: str):
    return conn.execute(
        text(f'SELECT {PACKAGE_COLUMNS} FROM patient_packages WHERE "tenantId" = :tenant'
             ' AND "patientId" = :patient AND "deletedAt" IS NULL ORDER BY "createdAt" DESC'),
        {"tenant": tenant_id, "patient": patient_id},
    ).mappings()


def patient_name(conn: Connection, tenant_id: str, patient_id: str):
    return conn.execute(
        text('SELECT p."fullName" FROM patient_tenant_links l JOIN patients p'
             ' ON p.id = l."patientId" AND p."deletedAt" IS NULL WHERE l."tenantId" = :tenant'
             ' AND l."patientId" = :patient AND l."deletedAt" IS NULL'),
        {"tenant": tenant_id, "patient": patient_id},
    ).scalar()


def insert_package(conn: Connection, values: dict):
    return conn.execute(
        text('INSERT INTO patient_packages ("tenantId", "patientId", "packageId",'
             ' "packageName", "packageCode", "departmentId", "assignedDoctorId",'
             ' "assignedDoctorName", "sittingsPurchased", "sittingsCompleted", "gapDays",'
             ' "purchaseDate", "expiryDate", price, status, notes) VALUES (:tenant, :patient,'
             " :packageId, :packageName, :packageCode, :departmentId, :assignedDoctorId,"
             " :assignedDoctorName, :purchased, 0, :gap, CAST(:purchase AS date),"
             " CAST(:expiry AS date), CAST(:price AS numeric), :status, :notes)"
             f" RETURNING {PACKAGE_COLUMNS}"),
        values,
    ).mappings().one()


def find_package(conn: Connection, tenant_id: str, patient_id: str, package_id: str):
    return conn.execute(
        text(f'SELECT {PACKAGE_COLUMNS} FROM patient_packages WHERE id = :id AND "tenantId" = :tenant'
             ' AND "patientId" = :patient AND "deletedAt" IS NULL'),
        {"id": package_id, "tenant": tenant_id, "patient": patient_id},
    ).mappings().first()


def record_sitting(conn: Connection, tenant_id: str, package_id: str, completed: int,
                   last: str, status: str) -> None:
    conn.execute(
        text('UPDATE patient_packages SET "sittingsCompleted" = :completed,'
             ' "lastSittingDate" = CAST(:last AS date), status = :status,'
             ' "updatedAt" = now() WHERE id = :id AND "tenantId" = :tenant'),
        {"completed": completed, "last": last, "id": package_id, "tenant": tenant_id,
         "status": status},
    )


def snapshot_row(conn: Connection, sql: str, params: dict):
    """One row of a snapshot query (the SQL is fixed in the snapshot queries below)."""
    return conn.execute(text(sql), params).mappings().first()


_MINE = '"tenantId" = :tenant AND "patientId" = :patient AND "deletedAt" IS NULL'


def snapshot_patient(conn: Connection, params: dict):
    # The patient master is shared by all clinics: only a linked one is shown.
    return snapshot_row(
        conn,
        'SELECT p.id, p."fullName", p."patientNumber", p.gender, p."dateOfBirth", p.phone,'
        ' p."lastVisit", p."primaryDoctor" FROM patients p WHERE p.id = :patient'
        ' AND p."deletedAt" IS NULL AND EXISTS (SELECT 1 FROM patient_tenant_links l'
        ' WHERE l."tenantId" = :tenant AND l."patientId" = p.id AND l."deletedAt" IS NULL)',
        params)


def snapshot_last_visit(conn: Connection, params: dict):
    return snapshot_row(
        conn,
        'SELECT a."appointmentDate", d."firstName", d."lastName" FROM appointments a'
        ' LEFT JOIN users u ON u.id = a."doctorId" AND u."deletedAt" IS NULL'
        ' LEFT JOIN user_profiles d ON d."userId" = u.id AND d."deletedAt" IS NULL'
        ' WHERE a."tenantId" = :tenant AND a."patientId" = :patient AND a."deletedAt" IS NULL'
        " AND a.status = 'completed' ORDER BY a.\"appointmentDate\" DESC,"
        ' a."startTime" DESC LIMIT 1', params)


def snapshot_upcoming(conn: Connection, params: dict):
    return snapshot_row(
        conn,
        f'SELECT count(*) AS total FROM appointments WHERE {_MINE}'
        ' AND "appointmentDate" >= CAST(:today AS date)'
        " AND status IN ('scheduled', 'confirmed', 'checked_in')", params)


def snapshot_outstanding(conn: Connection, params: dict):
    return snapshot_row(
        conn,
        f'SELECT COALESCE(SUM("amountDue"), 0) AS total FROM patient_invoices WHERE {_MINE}'
        " AND status != 'cancelled'", params)


def snapshot_advised(conn: Connection, params: dict):
    return snapshot_row(
        conn,
        f'SELECT MAX("followUpDate") AS value FROM appointment_prescriptions WHERE {_MINE}',
        params)


def package_balances(conn: Connection, tenant_id: str, package_ids: list) -> list:
    return conn.execute(
        text('SELECT a."patientPackageId", i."invoiceNumber", i."amountDue",'
             ' i.status::text AS status'
             ' FROM patient_advised_plans a JOIN patient_invoices i ON i.id = a."invoiceId"'
             ' AND i."tenantId" = a."tenantId" AND i."deletedAt" IS NULL'
             ' WHERE a."tenantId" = :tenant AND a."deletedAt" IS NULL'
             ' AND a."patientPackageId" = ANY(CAST(:ids AS uuid[]))'),
        {"tenant": tenant_id, "ids": package_ids},
    ).mappings().all()

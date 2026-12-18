"""All SQL for advised plans and their conversion to an invoice."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.patient_journey.entity.patient_journey_entity import SCOPE
from app.modules.patient_journey.repository.patient_journey_common_repository import insert, rows


def list_plans(conn: Connection, patient_id: str, tenant_id: str) -> list[dict]:
    return rows(conn, f'SELECT * FROM patient_advised_plans WHERE {SCOPE}'
                      ' ORDER BY "advisedOn" DESC, version DESC',
                patient=patient_id, tenant=tenant_id)


def find_locked(conn: Connection, plan_id: str, patient_id: str, tenant_id: str) -> list[dict]:
    # Locked so two requests cannot both bill or revise one version.
    return rows(conn, f"SELECT * FROM patient_advised_plans WHERE id = :id AND {SCOPE} FOR UPDATE",
                id=plan_id, patient=patient_id, tenant=tenant_id)


def role_name(conn: Connection, user_id: str):
    return conn.execute(
        text('SELECT r.name FROM users u LEFT JOIN roles r ON r.id = u."roleId"'
             ' AND r."deletedAt" IS NULL WHERE u.id = :id AND u."deletedAt" IS NULL'),
        {"id": user_id}).scalar()


def catalogue(conn: Connection, ids: list, tenant_id: str) -> list[dict]:
    return rows(
        conn, 'SELECT * FROM procedure_catalog WHERE id = ANY(CAST(:ids AS uuid[]))'
        ' AND "tenantId" = :t AND "deletedAt" IS NULL', ids=ids, t=tenant_id)


def saved_package(conn: Connection, tenant_id: str, package_id: str) -> list[dict]:
    return rows(conn, 'SELECT * FROM procedure_packages WHERE id = :id AND "tenantId" = :t'
                      ' AND "deletedAt" IS NULL', id=package_id, t=tenant_id)


def tax_rate(conn: Connection, tenant_id: str, rate_id) -> list[dict]:
    return rows(conn, 'SELECT * FROM tax_rates WHERE id = :id AND "tenantId" = :t'
                      ' AND "deletedAt" IS NULL', id=rate_id, t=tenant_id)


def last_estimate_no(conn: Connection, tenant_id: str, prefix: str):
    return conn.execute(
        text('SELECT "estimateNo" FROM patient_advised_plans WHERE "tenantId" = :t'
             ' AND "estimateNo" LIKE :p ORDER BY "estimateNo" DESC LIMIT 1'),
        {"t": tenant_id, "p": f"{prefix}%"}).scalar()


def patient_name(conn: Connection, patient_id):
    return conn.execute(
        text('SELECT "fullName" FROM patients WHERE id = :id AND "deletedAt" IS NULL'),
        {"id": patient_id}).scalar()


def insert_plan(conn: Connection, stored: dict) -> dict:
    return insert(conn, "patient_advised_plans", stored)


def supersede(conn: Connection, plan_id) -> None:
    conn.execute(text("UPDATE patient_advised_plans SET status = 'SUPERSEDED',"
                      ' "updatedAt" = now() WHERE id = :id'), {"id": plan_id})


def change(conn: Connection, plan_id, values: dict) -> dict:
    changes = ", ".join(f'"{k}" = :{k}' for k in values)
    return rows(conn, f'UPDATE patient_advised_plans SET {changes}, "updatedAt" = now()'
                      " WHERE id = :id RETURNING *", **values, id=plan_id)[0]


def branch_by_id(conn: Connection, branch_id: str, tenant_id: str):
    return conn.execute(
        text('SELECT id FROM branches WHERE id = :id AND "tenantId" = :t'
             ' AND "deletedAt" IS NULL'), {"id": branch_id, "t": tenant_id}).scalar()


def latest_visit_branch(conn: Connection, tenant_id: str, patient_id: str):
    return conn.execute(
        text('SELECT "branchId" FROM appointments WHERE "tenantId" = :t AND "patientId" = :p'
             ' AND "branchId" IS NOT NULL AND "deletedAt" IS NULL'
             ' ORDER BY "appointmentDate" DESC, "createdAt" DESC LIMIT 1'),
        {"t": tenant_id, "p": patient_id}).scalar()


def tenant_branches(conn: Connection, tenant_id: str) -> list:
    return conn.execute(
        text('SELECT id FROM branches WHERE "tenantId" = :t AND "deletedAt" IS NULL LIMIT 2'),
        {"t": tenant_id}).scalars().all()


def last_invoice_number(conn: Connection, pattern: str):
    # Invoice numbers are one sequence across every clinic, as the unique index is.
    return conn.execute(
        text('SELECT "invoiceNumber" FROM patient_invoices WHERE "invoiceNumber" LIKE :p'
             ' AND "deletedAt" IS NULL ORDER BY "invoiceNumber" DESC LIMIT 1'),
        {"p": pattern}).scalar()


def insert_invoice(conn: Connection, values: dict) -> dict:
    return insert(conn, "patient_invoices", values)


def insert_invoice_item(conn: Connection, values: dict) -> dict:
    return insert(conn, "patient_invoice_items", values)


def insert_payment(conn: Connection, values: dict) -> dict:
    return insert(conn, "patient_payments", values)


def insert_package(conn: Connection, values: dict) -> dict:
    return insert(conn, "patient_packages", values)

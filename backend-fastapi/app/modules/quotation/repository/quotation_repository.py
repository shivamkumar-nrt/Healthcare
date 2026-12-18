"""All SQL for quotations. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection


def find_row(conn: Connection, tenant_id: str, quotation_id: str):
    return conn.execute(
        text('SELECT * FROM quotations WHERE id = :id AND "tenantId" = :tenant'
             ' AND "deletedAt" IS NULL'),
        {"id": quotation_id, "tenant": tenant_id},
    ).mappings().first()


def patient_linked(conn: Connection, tenant_id: str, patient_id: str):
    return conn.execute(
        text('SELECT 1 FROM patient_tenant_links WHERE "tenantId" = :tenant'
             ' AND "patientId" = :patient AND "deletedAt" IS NULL'),
        {"tenant": tenant_id, "patient": patient_id},
    ).first()


def patient_name(conn: Connection, tenant_id: str, patient_id: str):
    return conn.execute(
        text('SELECT p."fullName" FROM patient_tenant_links l JOIN patients p'
             ' ON p.id = l."patientId" AND p."deletedAt" IS NULL'
             ' WHERE l."tenantId" = :tenant AND l."patientId" = :patient'
             ' AND l."deletedAt" IS NULL'),
        {"tenant": tenant_id, "patient": patient_id},
    ).scalar()


def count(conn: Connection, tenant_id: str) -> int:
    return conn.execute(
        text('SELECT count(*) FROM quotations WHERE "tenantId" = :tenant'
             ' AND "deletedAt" IS NULL'), {"tenant": tenant_id},
    ).scalar_one()


def appointment_branch(conn: Connection, tenant_id: str, appointment_id: str):
    return conn.execute(
        text('SELECT "branchId" FROM appointments WHERE id = :id AND "tenantId" = :tenant'
             ' AND "deletedAt" IS NULL'), {"id": appointment_id, "tenant": tenant_id},
    ).scalar()


def insert(conn: Connection, values: dict):
    names = ", ".join(f'"{key}"' for key in values)
    return conn.execute(
        text(f"INSERT INTO quotations ({names}) VALUES"
             f" ({', '.join(':' + key for key in values)}) RETURNING id"), values,
    ).scalar_one()


def ids_for_patient(conn: Connection, tenant_id: str, patient_id: str) -> list:
    return conn.execute(
        text('SELECT id FROM quotations WHERE "tenantId" = :tenant AND "patientId" = :patient'
             ' AND "deletedAt" IS NULL ORDER BY "createdAt" DESC'),
        {"tenant": tenant_id, "patient": patient_id},
    ).scalars().all()


def update(conn: Connection, tenant_id: str, quotation_id: str, values: dict) -> None:
    assignments = ", ".join(f'"{key}" = :{key}' for key in values)
    conn.execute(
        text(f'UPDATE quotations SET {assignments}, "updatedAt" = now()'
             ' WHERE id = :id AND "tenantId" = :tenant'),
        {**values, "id": quotation_id, "tenant": tenant_id},
    )


def insert_patient_package(conn: Connection, values: dict) -> None:
    conn.execute(
        text('INSERT INTO patient_packages ("tenantId", "patientId", "packageId",'
             ' "packageName", "sittingsPurchased", "sittingsCompleted", "gapDays",'
             ' "purchaseDate", "expiryDate", price, status) VALUES (:tenant, :patient,'
             " :package, :name, :sittings, 0, :gap, :bought, :expires, :price, :status)"),
        values,
    )

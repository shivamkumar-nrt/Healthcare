"""IPD ledger SQL: locking, numbering, charges and the stays that drive them."""

from sqlalchemy.engine import Connection

from app.core import ipd_second as db


def lock_admission(conn: Connection, admission_id: str) -> None:
    db.rows(conn, "SELECT id FROM ipd_admissions WHERE id = :id FOR UPDATE", id=admission_id)


def next_counter(conn: Connection, tenant_id: str, kind: str, year: int):
    return db.scalar(
        conn,
        'INSERT INTO ipd_billing_counters ("tenantId", kind, year, "lastNumber")'
        ' VALUES (:t, :k, :y, 1) ON CONFLICT ("tenantId", kind, year) DO UPDATE SET'
        ' "lastNumber" = ipd_billing_counters."lastNumber" + 1 RETURNING "lastNumber"',
        t=tenant_id, k=kind, y=year)


def charges(conn: Connection, tenant_id: str, admission_id: str) -> list[dict]:
    return db.rows(conn, 'SELECT * FROM ipd_charges WHERE "tenantId" = :t AND "admissionId" = :a'
                         ' AND "deletedAt" IS NULL', t=tenant_id, a=admission_id)


def insert_charge(conn: Connection, values: dict) -> str:
    return db.insert(conn, "ipd_charges", values)


def active_package(conn: Connection, tenant_id: str, admission_id: str) -> dict | None:
    return db.row(conn, 'SELECT * FROM ipd_admission_packages WHERE "tenantId" = :t AND'
                        ' "admissionId" = :a AND status = \'Active\' AND "deletedAt" IS NULL'
                        ' LIMIT 1', t=tenant_id, a=admission_id)


def bed_stays(conn: Connection, tenant: str, admission_id: str) -> list[dict]:
    return db.rows(conn, 'SELECT * FROM ipd_bed_stays WHERE "tenantId" = :t AND "admissionId"'
                         ' = :a AND "deletedAt" IS NULL ORDER BY "allocatedAt"',
                   t=tenant, a=admission_id)


def bed_places(conn: Connection, bed_ids: list[str]) -> list[dict]:
    return db.rows(
        conn,
        'SELECT b.id, b."bedNumber", w.name AS ward FROM hospital_beds b'
        ' LEFT JOIN procedure_rooms r ON r.id = b."roomId"'
        ' LEFT JOIN hospital_wards w ON w.id = r."wardId"'
        " WHERE b.id = ANY(CAST(:ids AS uuid[]))",
        ids=bed_ids)


def find_admission(conn: Connection, admission_id: str, tenant_id: str) -> dict | None:
    return db.row(conn, 'SELECT * FROM ipd_admissions WHERE id = :a AND "tenantId" = :t'
                        ' AND "deletedAt" IS NULL', a=admission_id, t=tenant_id)


def active_tariffs(conn: Connection, tenant_id: str) -> list[dict]:
    return db.rows(conn, 'SELECT * FROM ipd_tariffs WHERE "tenantId" = :t AND "isActive"'
                         ' AND "deletedAt" IS NULL', t=tenant_id)


def doctor_visits(conn: Connection, tenant_id: str, admission_id: str) -> list[dict]:
    return db.rows(conn, 'SELECT "doctorId", "startedAt" FROM ipd_doctor_visits WHERE'
                         ' "tenantId" = :t AND "admissionId" = :a AND "deletedAt" IS NULL',
                   t=tenant_id, a=admission_id)


def final_bills(conn: Connection, admission_id: str):
    return db.scalar(conn, 'SELECT count(*) FROM ipd_bills WHERE "admissionId" = :a AND'
                           ' "billType" = \'Final\' AND status = \'Issued\' AND "deletedAt" IS NULL',
                     a=admission_id)

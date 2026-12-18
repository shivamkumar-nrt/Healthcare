"""IPD billing SQL: charges, deposits, bills, payments and tariffs."""

from sqlalchemy.engine import Connection

from app.core import ipd_second as db


def owned_rows(conn: Connection, table: str, tenant: str, column: str, value: str,
               order: str = "") -> list[dict]:
    """Table, column and order come from this module, never from the request."""
    return db.rows(conn, f'SELECT * FROM {table} WHERE "tenantId" = :t AND "{column}" = :v'
                         f' AND "deletedAt" IS NULL{order}', t=tenant, v=value)


def active_tariffs(conn: Connection, tenant: str) -> list[dict]:
    return db.rows(conn, 'SELECT * FROM ipd_tariffs WHERE "tenantId" = :t AND "isActive"'
                         ' AND "deletedAt" IS NULL', t=tenant)


def visit_doctors(conn: Connection, tenant: str, admission_id: str) -> list[dict]:
    return db.rows(conn, 'SELECT DISTINCT "doctorId" FROM ipd_doctor_visits WHERE'
                         ' "tenantId" = :t AND "admissionId" = :a AND "deletedAt"'
                         " IS NULL", t=tenant, a=admission_id)


def active_sponsor_name(conn: Connection, tenant: str, admission_id: str) -> dict | None:
    return db.row(conn, 'SELECT "corporateName" FROM ipd_admission_corporates WHERE'
                        ' "tenantId" = :t AND "admissionId" = :a AND status = \'Active\''
                        ' AND "deletedAt" IS NULL LIMIT 1', t=tenant, a=admission_id)


def get_charge(conn: Connection, charge_id: str) -> dict:
    return db.row(conn, "SELECT * FROM ipd_charges WHERE id = :i", i=charge_id)


def find_charge_admission(conn: Connection, charge_id: str, tenant: str) -> dict | None:
    return db.row(conn, 'SELECT "admissionId" FROM ipd_charges WHERE id = :i AND'
                        ' "tenantId" = :t AND "deletedAt" IS NULL', i=charge_id, t=tenant)


def count_reversals(conn: Connection, charge_id: str):
    return db.scalar(conn, 'SELECT count(*) FROM ipd_charges WHERE "reversalOf" = :i AND'
                           ' "deletedAt" IS NULL', i=charge_id)


def deposit_payments_total(conn: Connection, tenant: str, admission_id: str):
    return db.scalar(conn, 'SELECT sum(amount) FROM ipd_payments WHERE "tenantId" = :t AND'
                           ' "admissionId" = :a AND method = \'Deposit\'',
                     t=tenant, a=admission_id)


def insert_deposit(conn: Connection, values: dict) -> str:
    return db.insert(conn, "ipd_deposits", values)


def get_deposit(conn: Connection, deposit_id: str) -> dict:
    return db.row(conn, "SELECT * FROM ipd_deposits WHERE id = :i", i=deposit_id)


def active_sponsor(conn: Connection, tenant: str, admission_id: str) -> dict | None:
    return db.row(conn, 'SELECT * FROM ipd_admission_corporates WHERE "tenantId" = :t AND'
                        ' "admissionId" = :a AND status = \'Active\' AND "deletedAt" IS NULL'
                        ' LIMIT 1', t=tenant, a=admission_id)


def sponsor_covered(conn: Connection, tenant: str, admission_id: str, sponsor_id):
    return db.scalar(conn, 'SELECT coalesce(sum("corporateShare"), 0) FROM ipd_bills WHERE'
                           ' "tenantId" = :t AND "admissionId" = :a AND "sponsorshipId" = :s'
                           " AND status = 'Issued' AND \"deletedAt\" IS NULL",
                     t=tenant, a=admission_id, s=sponsor_id)


def bill_notice_row(conn: Connection, bill_id, tenant: str) -> dict | None:
    return db.row(
        conn,
        'SELECT p.email, p.phone, a."admissionNumber", t.name AS clinic FROM ipd_bills b'
        ' JOIN patients p ON p.id = b."patientId" AND p."deletedAt" IS NULL'
        ' JOIN ipd_admissions a ON a.id = b."admissionId"'
        ' JOIN tenants t ON t.id = b."tenantId" WHERE b.id = :i AND b."tenantId" = :t',
        i=bill_id, t=tenant)


def insert_bill(conn: Connection, values: dict) -> str:
    return db.insert(conn, "ipd_bills", values)


def mark_charges_billed(conn: Connection, bill_id: str, charge_ids: list[str]) -> None:
    db.rows(conn, "UPDATE ipd_charges SET status = 'Billed', \"billId\" = :b, \"updatedAt\""
                  " = now() WHERE id = ANY(CAST(:ids AS uuid[])) RETURNING id",
            b=bill_id, ids=charge_ids)


def find_bill(conn: Connection, tenant: str, bill_id: str) -> dict | None:
    return db.row(conn, 'SELECT * FROM ipd_bills WHERE id = :i AND "tenantId" = :t AND'
                        ' "deletedAt" IS NULL', i=bill_id, t=tenant)


def admission_place(conn: Connection, admission_id) -> dict | None:
    return db.row(
        conn,
        'SELECT p."fullName", p."patientNumber", b."bedNumber", w.name AS ward'
        ' FROM ipd_admissions a LEFT JOIN patients p ON p.id = a."patientId"'
        ' LEFT JOIN hospital_beds b ON b.id = a."bedId"'
        ' LEFT JOIN procedure_rooms r ON r.id = b."roomId" AND r."deletedAt" IS NULL'
        ' LEFT JOIN hospital_wards w ON w.id = r."wardId" AND w."deletedAt" IS NULL'
        " WHERE a.id = :a", a=admission_id)


def count_bill_payments(conn: Connection, bill_id: str):
    return db.scalar(conn, 'SELECT count(*) FROM ipd_payments WHERE "billId" = :i AND'
                           ' "deletedAt" IS NULL', i=bill_id)


def release_bill_charges(conn: Connection, bill_id: str) -> None:
    db.rows(conn, "UPDATE ipd_charges SET status = 'Posted', \"billId\" = NULL, \"updatedAt\""
                  ' = now() WHERE "billId" = :i RETURNING id', i=bill_id)


def cancel_bill(conn: Connection, bill_id: str, user_id: str, at, reason: str) -> None:
    db.rows(conn, "UPDATE ipd_bills SET status = 'Cancelled', \"cancelledByUserId\" = :u,"
                  ' "cancelledAt" = :at, "cancelReason" = :r, "updatedAt" = now()'
                  " WHERE id = :i RETURNING id",
            i=bill_id, u=user_id, at=at, r=reason)


def insert_payment(conn: Connection, values: dict) -> str:
    return db.insert(conn, "ipd_payments", values)


def get_payment(conn: Connection, payment_id: str) -> dict:
    return db.row(conn, "SELECT * FROM ipd_payments WHERE id = :i", i=payment_id)


def list_active_tariffs(conn: Connection, tenant: str) -> list[dict]:
    return db.rows(conn, 'SELECT * FROM ipd_tariffs WHERE "tenantId" = :t AND "isActive" AND'
                         ' "deletedAt" IS NULL ORDER BY "chargeType", "createdAt"', t=tenant)


def find_tariff_for(conn: Connection, tenant: str, kind: str, doctor: str | None) -> dict | None:
    return db.row(
        conn,
        'SELECT * FROM ipd_tariffs WHERE "tenantId" = :t AND "chargeType" = :k AND '
        + ('"doctorId" = :d' if doctor else '"doctorId" IS NULL')
        + ' AND "deletedAt" IS NULL LIMIT 1', t=tenant, k=kind, d=doctor)


def save_tariff(conn: Connection, existing: dict, changes: dict) -> None:
    db.save(conn, "ipd_tariffs", existing, changes)


def insert_tariff(conn: Connection, values: dict) -> str:
    return db.insert(conn, "ipd_tariffs", values)


def find_tariff(conn: Connection, tariff_id: str, tenant: str) -> dict | None:
    return db.row(conn, 'SELECT * FROM ipd_tariffs WHERE id = :i AND "tenantId" = :t AND'
                        ' "deletedAt" IS NULL', i=tariff_id, t=tenant)


def soft_delete_tariff(conn: Connection, tariff_id: str) -> None:
    db.rows(conn, 'UPDATE ipd_tariffs SET "deletedAt" = now(), "updatedAt" = now()'
                  " WHERE id = :i RETURNING id", i=tariff_id)


def active_admissions(conn: Connection) -> list[dict]:
    return db.rows(conn, 'SELECT id, "tenantId" FROM ipd_admissions WHERE status ='
                         " 'Active' AND \"deletedAt\" IS NULL")

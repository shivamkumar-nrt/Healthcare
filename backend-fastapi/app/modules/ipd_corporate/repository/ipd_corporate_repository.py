"""All SQL for corporate sponsors. Receives an open connection; owns no transactions."""

from app.core import ipd_second as db
from app.modules.ipd_corporate.entity.ipd_corporate_entity import LINK_TABLE, TABLE


def count_uses(conn, tenant_id, ids):
    return db.rows(
        conn, f'SELECT "corporateId", count(*) AS n FROM {LINK_TABLE} WHERE'
              ' "tenantId" = :t AND "corporateId" = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS'
              ' NULL GROUP BY "corporateId"', t=tenant_id, ids=ids)


def sum_owed(conn, tenant_id, ids):
    return db.rows(
        conn, 'SELECT b."corporateId", sum(b."corporateShare" - coalesce(pay.paid, 0)) AS due'
              ' FROM ipd_bills b LEFT JOIN (SELECT "billId", sum(amount) AS paid FROM'
              ' ipd_payments WHERE "tenantId" = :t AND payer = \'Corporate\' AND "deletedAt" IS'
              ' NULL GROUP BY "billId") pay ON pay."billId" = b.id WHERE b."tenantId" = :t AND'
              ' b."corporateId" = ANY(CAST(:ids AS uuid[])) AND b.status = \'Issued\' AND'
              ' b."payerType" = \'Corporate\' AND b."deletedAt" IS NULL GROUP BY'
              ' b."corporateId"', t=tenant_id, ids=ids)


def find_companies(conn, tenant_id, include_all: bool):
    return db.rows(
        conn, f'SELECT * FROM {TABLE} WHERE "tenantId" = :t AND "deletedAt" IS NULL'
        + ("" if include_all else ' AND "isActive"') + " ORDER BY name LIMIT 500",
        t=tenant_id)


def find_company(conn, tenant_id, company_id):
    return db.row(conn, f'SELECT * FROM {TABLE} WHERE id = :i AND "tenantId" = :t AND'
                        ' "deletedAt" IS NULL', i=company_id, t=tenant_id)


def save_company(conn, found: dict, values: dict):
    return db.save(conn, TABLE, found, values)


def insert_company(conn, values: dict):
    return db.insert(conn, TABLE, values)


def final_bill(conn, tenant_id, admission_id):
    return db.scalar(conn, 'SELECT "billNumber" FROM ipd_bills WHERE "tenantId" = :t AND'
                           ' "admissionId" = :a AND "billType" = \'Final\' AND status ='
                           ' \'Issued\' AND "deletedAt" IS NULL LIMIT 1',
                     t=tenant_id, a=admission_id)


def find_sponsors(conn, tenant_id, admission_id):
    return db.rows(conn, f'SELECT * FROM {LINK_TABLE} WHERE "tenantId" = :t AND'
                         ' "admissionId" = :a AND "deletedAt" IS NULL ORDER BY "linkedAt"'
                         " DESC", t=tenant_id, a=admission_id)


def sponsor_money(conn, tenant_id, admission_id):
    return db.rows(
        conn, 'SELECT b."sponsorshipId", sum(b."corporateShare") AS share,'
              ' coalesce(sum(pay.paid), 0) AS paid FROM ipd_bills b LEFT JOIN (SELECT "billId",'
              ' sum(amount) AS paid FROM ipd_payments WHERE "tenantId" = :t AND "admissionId" ='
              ' :a AND payer = \'Corporate\' AND "deletedAt" IS NULL GROUP BY "billId") pay ON'
              ' pay."billId" = b.id WHERE b."tenantId" = :t AND b."admissionId" = :a AND'
              ' b.status = \'Issued\' AND b."payerType" = \'Corporate\' AND b."deletedAt" IS NULL'
              ' GROUP BY b."sponsorshipId"', t=tenant_id, a=admission_id)


def lock_admission(conn, admission_id: str) -> None:
    db.rows(conn, "SELECT id FROM ipd_admissions WHERE id = :i FOR UPDATE", i=admission_id)


def find_active_sponsor_name(conn, tenant_id, admission_id):
    return db.row(conn, f'SELECT "corporateName" FROM {LINK_TABLE} WHERE'
                        ' "tenantId" = :t AND "admissionId" = :a AND status ='
                        ' \'Active\' AND "deletedAt" IS NULL LIMIT 1',
                  t=tenant_id, a=admission_id)


def insert_sponsor(conn, values: dict):
    return db.insert(conn, LINK_TABLE, values)


def set_payment_corporate(conn, admission_id, tenant_id) -> None:
    db.rows(conn, 'UPDATE ipd_admissions SET "paymentMode" = \'Corporate\','
                  ' "updatedAt" = now() WHERE id = :i AND "tenantId" = :t RETURNING id',
            i=admission_id, t=tenant_id)


def find_active_sponsor_id(conn, tenant_id, admission_id):
    return db.row(conn, f'SELECT id FROM {LINK_TABLE} WHERE "tenantId" = :t AND'
                        ' "admissionId" = :a AND status = \'Active\' AND "deletedAt" IS'
                        " NULL LIMIT 1", t=tenant_id, a=admission_id)


def remove_sponsor(conn, sponsor_id, user_id, at, reason) -> None:
    db.rows(conn, f"UPDATE {LINK_TABLE} SET status = 'Removed',"
                  ' "removedByUserId" = :by, "removedAt" = :at, "removeReason" = :why,'
                  ' "updatedAt" = now() WHERE id = :i RETURNING id',
            by=user_id, at=at, why=reason, i=sponsor_id)


def set_payment_cash(conn, admission_id, tenant_id) -> None:
    db.rows(conn, 'UPDATE ipd_admissions SET "paymentMode" = \'Cash\', "updatedAt" = now()'
                  ' WHERE id = :i AND "tenantId" = :t AND "paymentMode" = \'Corporate\''
                  " RETURNING id", i=admission_id, t=tenant_id)


def receivable_bills(conn, tenant_id, branches, company):
    return db.rows(
        conn, 'SELECT b.id, b."billNumber", b."billType", b."admissionId",'
              ' a."admissionNumber", pt."fullName" AS patient, b."corporateId",'
              ' b."billToName", b."employeeId", b."authorisationRef", b."issuedAt",'
              ' to_char(b."corporateDueDate", \'YYYY-MM-DD\') AS due_date,'
              ' b."corporateShare" AS share, coalesce(pay.paid, 0) AS paid FROM ipd_bills b'
              ' JOIN ipd_admissions a ON a.id = b."admissionId" LEFT JOIN patients pt ON'
              ' pt.id = b."patientId" LEFT JOIN (SELECT "billId", sum(amount) AS paid FROM'
              ' ipd_payments WHERE "tenantId" = :t AND payer = \'Corporate\' AND'
              ' "deletedAt" IS NULL GROUP BY "billId") pay ON pay."billId" = b.id WHERE'
              ' b."tenantId" = :t AND b."branchId" = ANY(CAST(:b AS uuid[])) AND'
              ' b."deletedAt" IS NULL AND b.status = \'Issued\' AND b."payerType" ='
              ' \'Corporate\' AND b."corporateShare" - coalesce(pay.paid, 0) > 0.005'
        + (' AND b."corporateId" = :c' if company else "")
        + ' ORDER BY b."corporateDueDate", b."issuedAt" LIMIT 500',
        t=tenant_id, b=branches, **({"c": company} if company else {}))

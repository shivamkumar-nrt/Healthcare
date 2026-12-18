"""All SQL for IPD packages. Receives an open connection; owns no transactions."""

from app.modules.ipd_beds.service import ipd_beds_common_service as common
from app.modules.ipd_packages.entity.ipd_packages_entity import APPLIED, PACKAGES


def branch_names(conn, tenant: str) -> list:
    return common.rows(
        conn, 'SELECT id, name FROM branches WHERE "tenantId" = :t AND "deletedAt" IS NULL',
        t=tenant)


def usage_counts(conn, tenant: str, ids: list) -> list:
    return common.rows(
        conn, 'SELECT "packageId", count(*) AS n FROM ipd_admission_packages'
        ' WHERE "tenantId" = :t AND "packageId" = ANY(CAST(:ids AS uuid[]))'
        ' AND "deletedAt" IS NULL GROUP BY "packageId"', t=tenant, ids=ids)


def list_packages(conn, tenant: str, include_retired: bool) -> list:
    active = "" if include_retired else ' AND "isActive"'
    return common.rows(
        conn, 'SELECT * FROM ipd_packages WHERE "tenantId" = :t AND "deletedAt" IS NULL'
        f"{active} ORDER BY name", t=tenant)


def find_package(conn, tenant: str, package_id: str):
    return common.one(
        conn, 'SELECT * FROM ipd_packages WHERE id = :i AND "tenantId" = :t'
        ' AND "deletedAt" IS NULL', i=package_id, t=tenant)


def branch_exists(conn, tenant: str, branch):
    return common.one(
        conn, 'SELECT id FROM branches WHERE id = :i AND "tenantId" = :t'
        ' AND "deletedAt" IS NULL', i=branch, t=tenant)


def update_package(conn, row: dict, values: dict) -> dict:
    return common.update(conn, PACKAGES, row, values)


def insert_package(conn, values: dict) -> dict:
    return common.insert(conn, PACKAGES, values)


def find_admission(conn, tenant: str, admission_id: str):
    return common.one(
        conn, 'SELECT * FROM ipd_admissions WHERE id = :i AND "tenantId" = :t'
        ' AND "deletedAt" IS NULL', i=admission_id, t=tenant)


def final_bill(conn, admission_id: str):
    return common.one(
        conn, 'SELECT id, "billNumber" FROM ipd_bills WHERE "admissionId" = :a AND "billType" ='
        ' \'Final\' AND status = \'Issued\' AND "deletedAt" IS NULL LIMIT 1', a=admission_id)


def applied_for_admission(conn, tenant: str, admission_id: str) -> list:
    return common.rows(
        conn, 'SELECT * FROM ipd_admission_packages WHERE "tenantId" = :t AND "admissionId" ='
        ' :a AND "deletedAt" IS NULL ORDER BY "appliedAt" DESC', t=tenant, a=admission_id)


def charges_for_admission(conn, tenant: str, admission_id: str) -> list:
    return common.rows(
        conn, 'SELECT * FROM ipd_charges WHERE "tenantId" = :t AND "admissionId" = :a'
        ' AND "deletedAt" IS NULL', t=tenant, a=admission_id)


def profile_names(conn, ids: list) -> list:
    return common.rows(
        conn, 'SELECT "userId", "firstName", "lastName" FROM user_profiles'
        ' WHERE "userId" = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL', ids=ids)


def lock_admission(conn, admission_id: str) -> None:
    common.rows(conn, "SELECT id FROM ipd_admissions WHERE id = :i FOR UPDATE", i=admission_id)


def current_package(conn, tenant: str, admission_id: str):
    return common.one(
        conn, 'SELECT name FROM ipd_admission_packages WHERE "tenantId" = :t AND'
        ' "admissionId" = :a AND status = \'Active\' AND "deletedAt" IS NULL LIMIT 1',
        t=tenant, a=admission_id)


def billed_charges(conn, admission_id: str) -> list:
    return common.rows(
        conn, 'SELECT * FROM ipd_charges WHERE "admissionId" = :a AND status = \'Billed\''
        ' AND "deletedAt" IS NULL', a=admission_id)


def bill_numbers(conn, bill_ids: list) -> list:
    return common.rows(
        conn, 'SELECT "billNumber" FROM ipd_bills WHERE id = ANY(CAST(:ids AS uuid[]))'
        ' AND "deletedAt" IS NULL', ids=bill_ids)


def insert_applied(conn, values: dict) -> dict:
    return common.insert(conn, APPLIED, values)


def active_applied(conn, tenant: str, admission_id: str):
    return common.one(
        conn, 'SELECT * FROM ipd_admission_packages WHERE "tenantId" = :t AND "admissionId" ='
        ' :a AND status = \'Active\' AND "deletedAt" IS NULL LIMIT 1',
        t=tenant, a=admission_id)


def package_charge_billed(conn, admission_id: str, source: str):
    return common.one(
        conn, 'SELECT id FROM ipd_charges WHERE "admissionId" = :a AND "sourceType" = :s'
        ' AND status = \'Billed\' AND "deletedAt" IS NULL LIMIT 1',
        a=admission_id, s=source)


def update_applied(conn, row: dict, values: dict) -> dict:
    return common.update(conn, APPLIED, row, values)

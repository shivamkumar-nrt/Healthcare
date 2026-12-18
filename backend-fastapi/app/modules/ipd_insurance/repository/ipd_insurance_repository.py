"""All SQL for the IPD insurance tab. Receives an open connection; owns no transactions."""

from app.core import ipd_second as db


def policy_link(conn, admission_id: str, tenant: str) -> dict | None:
    return db.row(
        conn, 'SELECT l.id, l."memberId", l."policyNumberSnapshot", l."verificationStatus",'
              ' i.name AS insurer, t.name AS tpa, c.name AS claim_type'
              ' FROM patient_insurance_links l'
              ' LEFT JOIN insurance_providers i ON i.id = l."insurerId" AND i."deletedAt" IS NULL'
              ' LEFT JOIN insurance_tpas t ON t.id = l."tpaId" AND t."deletedAt" IS NULL'
              ' LEFT JOIN insurance_claim_types c ON c.id = l."claimTypeId"'
              ' AND c."deletedAt" IS NULL'
              ' WHERE l."admissionId" = :a AND l."tenantId" = :t AND l."deletedAt" IS NULL'
              ' LIMIT 1', a=admission_id, t=tenant)


def documents(conn, table: str, admission_id: str, tenant: str) -> list[dict]:
    return db.rows(
        conn, f'SELECT * FROM {table} WHERE "admissionId" = :a AND "tenantId" = :t'
              ' AND "deletedAt" IS NULL ORDER BY "createdAt"', a=admission_id, t=tenant)


def attach(conn, link_id: str, admission_id: str | None) -> None:
    db.rows(conn, 'UPDATE patient_insurance_links SET "admissionId" = :a, "updatedAt" = now()'
                  ' WHERE id = :i AND "admissionId" IS DISTINCT FROM CAST(:a AS uuid)'
                  ' RETURNING id', a=admission_id, i=link_id)


def find_link(conn, link_id: str, tenant: str) -> dict | None:
    return db.row(conn, 'SELECT id, "patientId", "admissionId" FROM'
                        ' patient_insurance_links WHERE id = :i AND "tenantId" = :t'
                        ' AND "deletedAt" IS NULL', i=link_id, t=tenant)

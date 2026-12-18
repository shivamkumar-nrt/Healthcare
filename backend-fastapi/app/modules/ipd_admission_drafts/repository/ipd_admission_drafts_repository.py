"""All SQL for admission drafts. Receives an open connection; owns no transactions."""

from sqlalchemy.engine import Connection

from app.modules.ipd_admission_drafts.entity.ipd_admission_drafts_entity import EXPIRED, OWN, TABLE
from app.modules.ipd_beds.service import ipd_beds_common_service as common


def delete_own(conn: Connection, tenant_id: str, user_id: str, draft_id: str) -> None:
    common.rows(conn, f"DELETE FROM ipd_admission_drafts WHERE id = :id AND {OWN} RETURNING id",
                id=draft_id, t=tenant_id, u=user_id)


def delete_expired(conn: Connection, tenant_id: str, user_id: str) -> None:
    common.rows(conn, f"DELETE FROM ipd_admission_drafts WHERE {OWN} AND {EXPIRED} RETURNING id",
                t=tenant_id, u=user_id)


def named_patients(conn: Connection, tenant_id: str, ids: list) -> list[dict]:
    # Only patients linked to this tenant are named.
    return common.rows(
        conn, 'SELECT p.id, p."fullName", p."patientNumber" FROM patients p'
        ' WHERE p."deletedAt" IS NULL AND p.id = ANY(CAST(:ids AS uuid[])) AND EXISTS'
        ' (SELECT 1 FROM patient_tenant_links l WHERE l."patientId" = p.id'
        ' AND l."tenantId" = :t AND l."deletedAt" IS NULL)', ids=ids, t=tenant_id)


def find_own(conn: Connection, tenant_id: str, user_id: str, draft_id: str) -> dict | None:
    return common.one(
        conn, f'SELECT * FROM ipd_admission_drafts WHERE id = :id AND {OWN} AND NOT ({EXPIRED})'
        ' AND "deletedAt" IS NULL', id=draft_id, t=tenant_id, u=user_id)


def list_own(conn: Connection, tenant_id: str, user_id: str, limit: int) -> list[dict]:
    return common.rows(
        conn, f'SELECT * FROM ipd_admission_drafts WHERE {OWN} AND "deletedAt" IS NULL'
        f' ORDER BY "updatedAt" DESC LIMIT {limit}', t=tenant_id, u=user_id)


def own_ids(conn: Connection, tenant_id: str, user_id: str) -> list[dict]:
    return common.rows(
        conn, f'SELECT id FROM ipd_admission_drafts WHERE {OWN} AND "deletedAt" IS NULL'
        ' ORDER BY "updatedAt" DESC', t=tenant_id, u=user_id)


def insert(conn: Connection, values: dict) -> dict:
    return common.insert(conn, TABLE, values)


def update(conn: Connection, draft: dict, values: dict) -> dict:
    return common.update(conn, TABLE, draft, values)


def find_appointment(conn: Connection, tenant_id: str, appointment_id: str) -> dict | None:
    return common.one(
        conn, 'SELECT * FROM appointments WHERE id = :id AND "tenantId" = :t'
        ' AND "deletedAt" IS NULL', id=appointment_id, t=tenant_id)


def active_admission(conn: Connection, tenant_id: str, patient_id) -> dict | None:
    return common.one(
        conn, 'SELECT "admissionNumber" FROM ipd_admissions WHERE "tenantId" = :t'
        " AND \"patientId\" = :p AND status = 'Active' AND \"deletedAt\" IS NULL LIMIT 1",
        t=tenant_id, p=patient_id)


def latest_prescription(conn: Connection, tenant_id: str, appointment_id) -> dict | None:
    return common.one(
        conn, 'SELECT diagnosis FROM appointment_prescriptions WHERE "appointmentId" = :a'
        ' AND "tenantId" = :t AND "deletedAt" IS NULL ORDER BY "createdAt" DESC LIMIT 1',
        a=appointment_id, t=tenant_id)


def find_patient(conn: Connection, patient_id) -> dict | None:
    return common.one(
        conn, 'SELECT * FROM patients WHERE id = :id AND "deletedAt" IS NULL', id=patient_id)


def draft_for_appointment(conn: Connection, tenant_id: str, user_id: str,
                          appointment_id) -> dict | None:
    return common.one(
        conn, f'SELECT * FROM ipd_admission_drafts WHERE {OWN} AND NOT ({EXPIRED})'
        " AND data ->> 'appointmentId' = :a AND \"deletedAt\" IS NULL"
        ' ORDER BY "updatedAt" DESC LIMIT 1', t=tenant_id, u=user_id, a=appointment_id)

"""All SQL for IPD rounds (visits, clinical notes, addenda). Receives an open connection."""

from app.modules.ipd_beds.service import ipd_beds_common_service as common
from app.modules.ipd_rounds.entity.ipd_rounds_entity import ADDENDA_TABLE, NOTES_TABLE, VISITS_TABLE, VISIT_LIST_MAX


def find_admission(conn, where: list, params: dict):
    return common.one(conn, f"SELECT a.* FROM ipd_admissions a WHERE {' AND '.join(where)}",
                      **params)


def visits(conn, tenant_id: str, admission_id: str, direction: str) -> list[dict]:
    return common.rows(
        conn, 'SELECT * FROM ipd_doctor_visits WHERE "tenantId" = :t AND "admissionId" = :a'
        f' AND "deletedAt" IS NULL ORDER BY "startedAt" {direction} LIMIT :n',
        t=tenant_id, a=admission_id, n=VISIT_LIST_MAX)


def open_visit(conn, tenant_id: str, admission_id: str, doctor_id: str) -> dict | None:
    return common.one(
        conn, 'SELECT * FROM ipd_doctor_visits WHERE "tenantId" = :t AND "admissionId" = :a'
        ' AND "doctorId" = :d AND "endedAt" IS NULL AND "deletedAt" IS NULL LIMIT 1',
        t=tenant_id, a=admission_id, d=doctor_id)


def insert_visit(conn, values: dict) -> dict:
    return common.insert(conn, VISITS_TABLE, values)


def lock_visit(conn, visit_id: str, tenant_id: str) -> dict | None:
    return common.one(
        conn, 'SELECT * FROM ipd_doctor_visits WHERE id = :id AND "tenantId" = :t'
        ' AND "deletedAt" IS NULL FOR UPDATE', id=visit_id, t=tenant_id)


def update_visit(conn, visit: dict, changes: dict) -> dict:
    return common.update(conn, VISITS_TABLE, visit, changes)


def list_notes(conn, tenant_id: str, admission_id: str, user_id: str, limit: int) -> list[dict]:
    # Others' drafts and private notes never leave the database.
    return common.rows(
        conn, 'SELECT * FROM ipd_clinical_notes WHERE "tenantId" = :t AND "admissionId" = :a'
        ' AND "deletedAt" IS NULL AND ("authorId" = :u OR (status = \'Signed\''
        ' AND "isPrivate" = false)) ORDER BY "createdAt" DESC LIMIT :n',
        t=tenant_id, a=admission_id, u=user_id, n=limit)


def addenda_for(conn, tenant_id: str, note_ids: list) -> list[dict]:
    return common.rows(
        conn, 'SELECT * FROM ipd_note_addenda WHERE "tenantId" = :t'
        ' AND "noteId" = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL'
        ' ORDER BY "createdAt"', t=tenant_id, ids=note_ids)


def visit_on_admission(conn, tenant_id: str, admission_id: str, visit_id) -> dict | None:
    return common.one(
        conn, 'SELECT id FROM ipd_doctor_visits WHERE id = :id AND "tenantId" = :t'
        ' AND "admissionId" = :a AND "deletedAt" IS NULL',
        id=visit_id, t=tenant_id, a=admission_id)


def insert_note(conn, values: dict) -> dict:
    return common.insert(conn, NOTES_TABLE, values)


def find_note(conn, tenant_id: str, note_id: str, lock: bool) -> dict | None:
    return common.one(
        conn, 'SELECT * FROM ipd_clinical_notes WHERE id = :id AND "tenantId" = :t'
        f' AND "deletedAt" IS NULL{" FOR UPDATE" if lock else ""}',
        id=note_id, t=tenant_id)


def update_note(conn, note: dict, changes: dict) -> dict:
    return common.update(conn, NOTES_TABLE, note, changes)


def insert_addendum(conn, values: dict) -> dict:
    return common.insert(conn, ADDENDA_TABLE, values)

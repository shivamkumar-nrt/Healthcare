"""All SQL for theatre cases. Receives an open connection; owns no transactions."""

import json

from sqlalchemy import text

from app.core import ipd_second as db
from app.modules.ipd_ot.entity.ipd_ot_entity import TABLE, TEAM_TABLE


def update_case(conn, record_id: str, values: dict) -> None:
    sets, params = [], {"row_id": record_id}
    for key, value in values.items():
        if key in ("checklists", "anaesthesiaRecord", "intraOpRecord"):
            sets.append(f'"{key}" = CAST(:{key} AS jsonb)')
            value = json.dumps(value)
        else:
            sets.append(f'"{key}" = :{key}')
        params[key] = value
    sets.append('"updatedAt" = now()')
    conn.execute(text(f"UPDATE {TABLE} SET {', '.join(sets)} WHERE id = :row_id"), params)


def find_case(conn, params: dict, scope: str, lock: bool):
    return db.row(conn, f'SELECT o.* FROM {TABLE} o WHERE o.id = :id AND o."tenantId" ='
                        f' :tenant AND o."deletedAt" IS'
                        f" NULL{scope}{' FOR UPDATE' if lock else ''}", **params)


def find_team(conn, case_ids: list):
    return db.rows(conn, f'SELECT "caseId", "userId", role FROM {TEAM_TABLE} WHERE'
                         ' "caseId" = ANY(CAST(:ids AS uuid[]))', ids=case_ids)


def find_admissions(conn, admission_ids: list):
    return db.rows(
        conn, 'SELECT a.id, a."admissionNumber", p."fullName", p."patientNumber", b."bedNumber",'
              " w.name AS ward FROM ipd_admissions a LEFT JOIN patients p ON p.id ="
              ' a."patientId" AND p."deletedAt" IS NULL LEFT JOIN hospital_beds b ON b.id ='
              ' a."bedId" LEFT JOIN procedure_rooms r ON r.id = b."roomId" LEFT JOIN'
              ' hospital_wards w ON w.id = r."wardId" WHERE a.id = ANY(CAST(:ids AS uuid[]))'
              ' AND a."deletedAt" IS NULL', ids=admission_ids)


def find_room_names(conn, room_ids: list):
    return db.rows(
        conn, "SELECT id, name FROM procedure_rooms WHERE id = ANY(CAST(:ids AS uuid[]))",
        ids=room_ids)


def find_rooms(conn, params: dict, scope: str):
    return db.rows(conn, 'SELECT r.id, r.name, r.type, r."branchId" FROM procedure_rooms r'
                         ' WHERE r."tenantId" = :tenant AND r."isActive" AND r.type ='
                         f' ANY(:types) AND r."branchId" IS NOT NULL{scope} ORDER BY r.name',
                   **params)


def find_staff(conn, tenant_id, branch_id):
    return db.rows(
        conn, 'SELECT DISTINCT u.id, p."firstName", p."lastName", r.name AS role FROM users u'
              ' LEFT JOIN user_profiles p ON p."userId" = u.id LEFT JOIN roles r ON r.id ='
              ' u."roleId" WHERE u."tenantId" = :t AND u."isActive" AND u."deletedAt" IS NULL'
              " AND (CAST(:b AS uuid) IS NULL OR EXISTS (SELECT 1 FROM"
              ' user_branch_assignments a WHERE a."userId" = u.id AND a."branchId" ='
              ' CAST(:b AS uuid))) ORDER BY p."firstName", p."lastName" LIMIT 300',
        t=tenant_id, b=branch_id)


def find_board(conn, params: dict, where: str):
    return db.rows(conn, f'SELECT o.* FROM {TABLE} o WHERE o."tenantId" = :tenant AND'
                         ' o."scheduledStart" >= :from AND o."scheduledStart" < :to AND'
                         f' o."deletedAt" IS NULL{where} ORDER BY o."scheduledStart"', **params)


def find_for_admission(conn, tenant_id, admission_id):
    return db.rows(
        conn, f'SELECT * FROM {TABLE} WHERE "tenantId" = :t AND "admissionId" = :a AND'
              ' "deletedAt" IS NULL ORDER BY "scheduledStart" DESC', t=tenant_id,
        a=admission_id)


def lock_admission(conn, admission_id: str) -> None:
    db.rows(conn, "SELECT id FROM ipd_admissions WHERE id = :i FOR UPDATE", i=admission_id)


def admission_status(conn, admission_id: str):
    return db.scalar(conn, 'SELECT status FROM ipd_admissions WHERE id = :i AND "deletedAt" IS'
                           " NULL", i=admission_id)


def find_room(conn, tenant_id, room_id):
    return db.row(conn, 'SELECT "isActive", type, "branchId" FROM procedure_rooms WHERE id = :i'
                        ' AND "tenantId" = :t', i=room_id, t=tenant_id)


def find_active_users(conn, tenant_id, user_ids: list):
    return db.rows(conn, 'SELECT id FROM users WHERE id = ANY(CAST(:ids AS uuid[])) AND'
                         ' "tenantId" = :t AND "isActive" AND "deletedAt" IS NULL',
                   ids=user_ids, t=tenant_id)


def lock_room(conn, room_id: str) -> None:
    db.rows(conn, "SELECT id FROM procedure_rooms WHERE id = :i FOR UPDATE", i=room_id)


def lock_users(conn, user_ids: list) -> None:
    db.rows(conn, "SELECT id FROM users WHERE id = ANY(CAST(:ids AS uuid[])) ORDER BY id FOR"
                  " UPDATE", ids=user_ids)


def find_overlapping(conn, tenant_id, start, end, except_case):
    return db.rows(
        conn, 'SELECT id, "roomId", "admissionId", "scheduledStart", "scheduledEnd",'
              f' "procedureName" FROM {TABLE} WHERE "tenantId" = :t AND status IN'
              " ('Scheduled', 'InProgress') AND \"scheduledStart\" < :end AND \"scheduledEnd\" >"
              " :start AND \"deletedAt\" IS NULL AND (CAST(:except AS uuid) IS NULL OR id <> CAST(:except AS uuid))",
        t=tenant_id, start=start, end=end, **{"except": except_case})


def delete_team(conn, case_id: str) -> None:
    conn.execute(text(f'DELETE FROM {TEAM_TABLE} WHERE "caseId" = :c'), {"c": case_id})


def insert_team_member(conn, values: dict):
    return db.insert(conn, TEAM_TABLE, values)


def insert_case(conn, values: dict):
    return db.insert(conn, TABLE, values)

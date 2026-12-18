"""All SQL for IPD consults. Receives an open connection; owns no transactions."""

from sqlalchemy.engine import Connection

from app.modules.ipd_beds.repository.ipd_beds_repository import insert, one, rows, update

TABLE = "ipd_consult_requests"


def schedule_departments(conn: Connection, tenant_id: str, doctor_id: str) -> list:
    return rows(
        conn, 'SELECT "departmentId" FROM schedules WHERE "tenantId" = :t AND "doctorId" = :d'
        ' AND "deletedAt" IS NULL', t=tenant_id, d=doctor_id)


def find_admission(conn: Connection, admission_id: str, tenant_id: str):
    return one(
        conn, 'SELECT * FROM ipd_admissions WHERE id = :id AND "tenantId" = :t'
        ' AND "deletedAt" IS NULL', id=admission_id, t=tenant_id)


def find_request(conn: Connection, consult_id: str, tenant_id: str, lock: bool = False):
    return one(
        conn, 'SELECT * FROM ipd_consult_requests WHERE id = :id AND "tenantId" = :t'
        f' AND "deletedAt" IS NULL{" FOR UPDATE" if lock else ""}',
        id=consult_id, t=tenant_id)


def rows_by_id(conn: Connection, table: str, ids: list, where: str = "", **params) -> list:
    return rows(
        conn, f"SELECT * FROM {table} WHERE id = ANY(CAST(:ids AS uuid[]))"
        f' AND "deletedAt" IS NULL{where}', ids=ids, **params)


def profiles_of(conn: Connection, ids: list) -> list:
    return rows(
        conn, 'SELECT * FROM user_profiles WHERE "userId" = ANY(CAST(:ids AS uuid[]))'
        ' AND "deletedAt" IS NULL', ids=ids)


def admission_facts(conn: Connection, admission_id: str):
    return one(
        conn, 'SELECT a."admissionNumber", b."bedNumber", w.name AS ward FROM ipd_admissions a'
        ' LEFT JOIN hospital_beds b ON b.id = a."bedId" AND b."deletedAt" IS NULL'
        ' LEFT JOIN procedure_rooms r ON r.id = b."roomId" AND r."deletedAt" IS NULL'
        ' LEFT JOIN hospital_wards w ON w.id = r."wardId" AND w."deletedAt" IS NULL'
        ' WHERE a.id = :id AND a."deletedAt" IS NULL', id=admission_id)


def patient_name(conn: Connection, patient_id: str):
    return one(
        conn, 'SELECT "fullName" FROM patients WHERE id = :id AND "deletedAt" IS NULL',
        id=patient_id)


def department_members(conn: Connection, department_id, tenant_id: str) -> list:
    return rows(
        conn, 'SELECT "userId" AS id FROM user_profiles WHERE "departmentId" = :d'
        ' AND "deletedAt" IS NULL UNION SELECT "doctorId" FROM schedules'
        ' WHERE "tenantId" = :t AND "departmentId" = :d AND "deletedAt" IS NULL',
        d=department_id, t=tenant_id)


def find_department(conn: Connection, department_id: str, tenant_id: str):
    return one(
        conn, 'SELECT id FROM departments WHERE id = :id AND "tenantId" = :t'
        ' AND "deletedAt" IS NULL', id=department_id, t=tenant_id)


def open_duplicate(conn: Connection, tenant_id: str, admission_id, department_id, doctor_id):
    return one(
        conn, 'SELECT id FROM ipd_consult_requests WHERE "tenantId" = :t'
        ' AND "admissionId" = :a AND status IN (\'Pending\', \'Accepted\')'
        ' AND "departmentId" IS NOT DISTINCT FROM CAST(:dep AS uuid)'
        ' AND "doctorId" IS NOT DISTINCT FROM CAST(:doc AS uuid)'
        ' AND "deletedAt" IS NULL LIMIT 1',
        t=tenant_id, a=admission_id, dep=department_id, doc=doctor_id)


def insert_request(conn: Connection, values: dict):
    return insert(conn, TABLE, values)


def update_request(conn: Connection, row: dict, values: dict):
    return update(conn, TABLE, row, values)


def find_note(conn: Connection, note_id, tenant_id: str, admission_id):
    return one(
        conn, 'SELECT * FROM ipd_clinical_notes WHERE id = :id AND "tenantId" = :t'
        ' AND "admissionId" = :a AND "deletedAt" IS NULL', id=note_id, t=tenant_id,
        a=admission_id)


def find_visit(conn: Connection, visit_id, tenant_id: str, admission_id):
    return one(
        conn, 'SELECT * FROM ipd_doctor_visits WHERE id = :id AND "tenantId" = :t'
        ' AND "admissionId" = :a AND "deletedAt" IS NULL', id=visit_id, t=tenant_id,
        a=admission_id)


def requests_for_admission(conn: Connection, tenant_id: str, admission_id) -> list:
    return rows(
        conn, 'SELECT * FROM ipd_consult_requests WHERE "tenantId" = :t'
        ' AND "admissionId" = :a AND "deletedAt" IS NULL ORDER BY "requestedAt" DESC',
        t=tenant_id, a=admission_id)


def queue_rows(conn: Connection, tenant_id: str, branches, statuses: list, scope: str,
               user_id: str) -> list:
    where = ['"tenantId" = :t', '"branchId" = ANY(CAST(:branches AS uuid[]))',
             "status = ANY(:statuses)", '"deletedAt" IS NULL']
    params = {"t": tenant_id, "branches": branches, "statuses": statuses}
    limit = ""
    if scope == "raised":
        where.append('"requestedByUserId" = :me')
        params["me"] = user_id
    elif scope == "all":
        limit = " LIMIT 500"
    return rows(
        conn, f"SELECT * FROM ipd_consult_requests WHERE {' AND '.join(where)}{limit}", **params)

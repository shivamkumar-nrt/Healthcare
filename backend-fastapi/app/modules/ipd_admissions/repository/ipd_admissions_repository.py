"""Admissions SQL."""

from sqlalchemy.engine import Connection

from app.modules.ipd_beds.service import ipd_beds_common_service as common


def scope_conditions(tenant_id: str) -> tuple[list[str], dict]:
    return ['a."tenantId" = :tenant', 'a."deletedAt" IS NULL'], {"tenant": tenant_id}


def primary_attendants(conn: Connection, tenant_id: str, admission_ids: list) -> list[dict]:
    return common.rows(
        conn, 'SELECT * FROM ipd_attendants WHERE "tenantId" = :t AND "isPrimary" = true'
        " AND status = 'Active' AND \"deletedAt\" IS NULL"
        ' AND "admissionId" = ANY(CAST(:ids AS uuid[]))', t=tenant_id, ids=admission_ids)


def patients_by_ids(conn: Connection, ids: list) -> list[dict]:
    return common.rows(
        conn, 'SELECT * FROM patients WHERE "deletedAt" IS NULL'
        ' AND id = ANY(CAST(:ids AS uuid[]))', ids=ids)


def departments_by_ids(conn: Connection, ids: list) -> list[dict]:
    return common.rows(
        conn, 'SELECT id, name FROM departments WHERE "deletedAt" IS NULL'
        ' AND id = ANY(CAST(:ids AS uuid[]))', ids=ids)


def find_scoped(conn: Connection, where: list[str], params: dict, admission_id: str,
                lock: bool) -> dict | None:
    where = [*where, "a.id = :id"]
    return common.one(
        conn, f"SELECT a.* FROM ipd_admissions a WHERE {' AND '.join(where)}"
        f"{' FOR UPDATE' if lock else ''}", **params, id=admission_id)


def list_scoped(conn: Connection, where: list[str], params: dict, ward: str | None,
                ward_id: str | None, take: float | None) -> list[dict]:
    where = list(where)
    params = dict(params)
    if ward or ward_id:
        inner = ['b.id = a."bedId"', 'b."deletedAt" IS NULL', 'r."deletedAt" IS NULL',
                 'w."deletedAt" IS NULL']
        if ward_id:
            inner.append("w.id = :ward_id")
            params["ward_id"] = ward_id
        if ward:
            inner.append("w.name = :ward")
            params["ward"] = ward
        where.append(
            'EXISTS (SELECT 1 FROM hospital_beds b JOIN procedure_rooms r ON r.id = b."roomId"'
            f' JOIN hospital_wards w ON w.id = r."wardId" WHERE {" AND ".join(inner)})')
    limit = ""
    if take is not None:
        limit = " LIMIT :take"
        params["take"] = take
    return common.rows(
        conn, f"SELECT a.* FROM ipd_admissions a WHERE {' AND '.join(where)}"
        f' ORDER BY a."admittedOn" DESC{limit}', **params)


def doctor_branch_assignment(conn: Connection, tenant_id: str, doctor_id: str,
                             branch_id: str) -> dict | None:
    return common.one(
        conn, 'SELECT 1 AS x FROM user_branch_assignments WHERE "tenantId" = :t AND "userId" = :u'
        ' AND "branchId" = :b AND "deletedAt" IS NULL LIMIT 1',
        t=tenant_id, u=doctor_id, b=branch_id)


def find_department(conn: Connection, tenant_id: str, department_id) -> dict | None:
    return common.one(
        conn, 'SELECT id, name FROM departments WHERE id = :id AND "tenantId" = :t'
        ' AND "deletedAt" IS NULL', id=department_id, t=tenant_id)


def next_admission_sequence(conn: Connection, tenant_id: str, branch_id: str, year: int):
    return common.one(
        conn, 'INSERT INTO ipd_admission_number_counters ("tenantId", "branchId", year,'
        ' "lastNumber") VALUES (:t, :b, :y, 1) ON CONFLICT ("tenantId", "branchId", year)'
        ' DO UPDATE SET "lastNumber" = ipd_admission_number_counters."lastNumber" + 1'
        ' RETURNING "lastNumber"', t=tenant_id, b=branch_id, y=year)["lastNumber"]


def branch_code(conn: Connection, branch_id: str):
    return common.one(conn, "SELECT code FROM branches WHERE id = :id", id=branch_id)["code"]


def next_billing_sequence(conn: Connection, tenant_id: str, kind: str, year: int):
    return common.one(
        conn, 'INSERT INTO ipd_billing_counters ("tenantId", kind, year, "lastNumber")'
        ' VALUES (:t, :k, :y, 1) ON CONFLICT ("tenantId", kind, year)'
        ' DO UPDATE SET "lastNumber" = ipd_billing_counters."lastNumber" + 1'
        ' RETURNING "lastNumber"', t=tenant_id, k=kind, y=year)["lastNumber"]


def find_tenant_patient(conn: Connection, patient_id, tenant_id: str) -> dict | None:
    return common.one(
        conn, 'SELECT p.* FROM patients p WHERE p.id = :p AND p."deletedAt" IS NULL AND EXISTS'
        ' (SELECT 1 FROM patient_tenant_links l WHERE l."patientId" = p.id AND l."tenantId" = :t'
        ' AND l."deletedAt" IS NULL)', p=patient_id, t=tenant_id)


def find_active_for_patient(conn: Connection, tenant_id: str, patient_id) -> dict | None:
    return common.one(conn, 'SELECT id FROM ipd_admissions WHERE "tenantId" = :t AND "patientId" = :p'
                      " AND status = 'Active' AND \"deletedAt\" IS NULL LIMIT 1",
                      t=tenant_id, p=patient_id)


def find_appointment(conn: Connection, appointment_id, tenant_id: str) -> dict | None:
    return common.one(
        conn, 'SELECT * FROM appointments WHERE id = :id AND "tenantId" = :t'
        ' AND "deletedAt" IS NULL', id=appointment_id, t=tenant_id)


def insert_admission(conn: Connection, values: dict) -> dict:
    return common.insert(conn, "ipd_admissions", values)


def insert_deposit(conn: Connection, values: dict) -> dict:
    return common.insert(conn, "ipd_deposits", values)


def insert_attendant(conn: Connection, values: dict) -> dict:
    return common.insert(conn, "ipd_attendants", values)


def release_reserved_beds(conn: Connection, now, tenant_id: str, patient_id, bed_id) -> None:
    common.rows(
        conn, "UPDATE hospital_beds SET status = 'Vacant', \"reservedForPatientId\" = NULL,"
        ' "reservedByUserId" = NULL, "statusNote" = NULL, "statusChangedAt" = :now,'
        ' "updatedAt" = now() WHERE "tenantId" = :t AND "reservedForPatientId" = :p'
        " AND status = 'Reserved' AND id <> :bed AND \"currentAdmissionId\" IS NULL RETURNING id",
        now=now, t=tenant_id, p=patient_id, bed=bed_id)


def update_admission(conn: Connection, admission: dict, changes: dict) -> None:
    common.update(conn, "ipd_admissions", admission, changes)


def branding_timezone(conn: Connection, tenant_id: str) -> dict | None:
    return common.one(conn, 'SELECT timezone FROM branding_settings WHERE "tenantId" = :t'
                      ' AND "deletedAt" IS NULL LIMIT 1', t=tenant_id)

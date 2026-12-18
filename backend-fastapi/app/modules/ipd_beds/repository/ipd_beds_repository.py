"""All SQL for the IPD bed board and the helpers the ipd_* packages share.

Receives an open connection; owns no transactions."""

import json

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.ipd_beds.entity.ipd_beds_entity import LIVE_LOCATION, LOCATION_COLUMNS, MAX_BEDS


def rows(conn: Connection, sql: str, **params) -> list[dict]:
    return [_plain(r) for r in conn.execute(text(sql), params).mappings()]


def one(conn: Connection, sql: str, **params) -> dict | None:
    row = conn.execute(text(sql), params).mappings().first()
    return _plain(row) if row is not None else None


def _plain(row) -> dict:
    """UUIDs as the strings TypeORM hands out."""
    return {k: str(v) if type(v).__name__ == "UUID" else v for k, v in row.items()}


def insert(conn: Connection, table: str, values: dict) -> dict:
    """INSERT .. RETURNING *. Keys are column names from code; dicts and lists go in as jsonb."""
    columns = ", ".join(f'"{k}"' for k in values)
    marks = ", ".join(_mark(k, v) for k, v in values.items())
    return one(conn, f"INSERT INTO {table} ({columns}) VALUES ({marks}) RETURNING *",
               **{k: _bind(v) for k, v in values.items()})


def update(conn: Connection, table: str, row: dict, changes: dict) -> dict:
    """TypeORM save(): only changed columns are written, and updatedAt moves only then."""
    changed = {k: v for k, v in changes.items() if row.get(k) != v}
    if not changed:
        return row
    sets = ", ".join(f'"{k}" = {_mark(k, v)}' for k, v in changed.items())
    return one(conn, f'UPDATE {table} SET {sets}, "updatedAt" = now() WHERE id = :_id RETURNING *',
               _id=row["id"], **{k: _bind(v) for k, v in changed.items()})


def _is_json(value) -> bool:
    return isinstance(value, (dict, list))  # a text[] column is given as a tuple


def _mark(key: str, value) -> str:
    return f"CAST(:{key} AS jsonb)" if _is_json(value) else f":{key}"


def _bind(value):
    if isinstance(value, tuple):
        return list(value)
    return json.dumps(value) if _is_json(value) else value


def insert_activity_log(conn: Connection, values: dict) -> None:
    conn.execute(
        text('INSERT INTO activity_logs ("tenantId", "actorUserId", "actorNamespace", action,'
             ' "entityType", "entityId", "oldData", "newData", "requestId", ip, "userAgent")'
             " VALUES (:tenant, :user, :namespace, :action, :type, :entity,"
             " CAST(:old AS jsonb), CAST(:new AS jsonb), :request_id, :ip, :agent)"),
        values)


# ----------------------------------------------------------------------------- bed board

def find_beds(conn: Connection, where: list, params: dict) -> list[dict]:
    return rows(
        conn, f'SELECT b.*, {LOCATION_COLUMNS} FROM hospital_beds b'
        f'{LIVE_LOCATION} WHERE {" AND ".join(where)}'
        ' ORDER BY bl.name ASC, f."floorNumber" ASC, w.name ASC, r.name ASC, b."bedNumber" ASC'
        f' LIMIT {MAX_BEDS}', **params)


def room_bed_counts(conn: Connection, room_ids: list) -> list[dict]:
    return rows(
        conn, 'SELECT "roomId", COUNT(*) AS count FROM hospital_beds WHERE "isActive" = true'
        ' AND "deletedAt" IS NULL AND "roomId" = ANY(CAST(:ids AS uuid[])) GROUP BY "roomId"',
        ids=room_ids)


def patient_full_names(conn: Connection, ids: list) -> list[dict]:
    return rows(
        conn, 'SELECT id, "fullName" FROM patients WHERE "deletedAt" IS NULL'
        ' AND id = ANY(CAST(:ids AS uuid[]))', ids=ids)


def active_admissions_by_ids(conn: Connection, tenant_id: str, ids: list) -> list[dict]:
    return rows(
        conn, 'SELECT * FROM ipd_admissions WHERE "tenantId" = :t AND status = \'Active\''
        ' AND "deletedAt" IS NULL AND id = ANY(CAST(:ids AS uuid[]))',
        t=tenant_id, ids=ids)


def occupant_patients(conn: Connection, ids: list) -> list[dict]:
    return rows(
        conn, 'SELECT id, "fullName", "patientNumber", gender, "dateOfBirth" FROM patients'
        ' WHERE "deletedAt" IS NULL AND id = ANY(CAST(:ids AS uuid[]))', ids=ids)


def profile_names(conn: Connection, ids: list) -> list[dict]:
    return rows(
        conn, 'SELECT "userId", "firstName", "lastName" FROM user_profiles'
        ' WHERE "deletedAt" IS NULL AND "userId" = ANY(CAST(:ids AS uuid[]))', ids=ids)


def patient_link(conn: Connection, **params) -> dict | None:
    return one(conn, 'SELECT id FROM patient_tenant_links WHERE "patientId" = :p'
               ' AND "tenantId" = :t AND "deletedAt" IS NULL LIMIT 1', **params)


def active_admission_of(conn: Connection, **params) -> dict | None:
    return one(conn, 'SELECT id FROM ipd_admissions WHERE "tenantId" = :t AND "patientId" = :p'
               " AND status = 'Active' AND \"deletedAt\" IS NULL LIMIT 1", **params)


def reserved_bed_of(conn: Connection, **params) -> dict | None:
    return one(conn, 'SELECT "bedNumber" FROM hospital_beds WHERE "tenantId" = :t'
               ' AND "reservedForPatientId" = :p AND status = \'Reserved\''
               ' AND "deletedAt" IS NULL LIMIT 1', **params)


# ----------------------------------------------------------------------------- allotment

def bed_locations(conn: Connection, tenant_id: str, ids: list) -> list[dict]:
    sql = (f'SELECT {LOCATION_COLUMNS} FROM hospital_beds b'
           ' JOIN procedure_rooms r ON r.id = b."roomId"'
           ' LEFT JOIN hospital_wards w ON w.id = r."wardId"'
           ' LEFT JOIN hospital_floors f ON f.id = w."floorId"'
           ' LEFT JOIN hospital_buildings bl ON bl.id = f."buildingId"'
           ' WHERE b."tenantId" = :tenant AND b.id = ANY(CAST(:ids AS uuid[]))')
    return rows(conn, sql, tenant=tenant_id, ids=ids)


def lock_bed(conn: Connection, tenant_id: str, bed_id, branch_id=None) -> dict | None:
    sql = 'SELECT * FROM hospital_beds WHERE id = :id AND "tenantId" = :tenant AND "deletedAt" IS NULL'
    if branch_id is not None:
        sql += ' AND "branchId" = :branch'
    return one(conn, sql + " FOR UPDATE", id=str(bed_id), tenant=tenant_id,
               **({} if branch_id is None else {"branch": str(branch_id)}))


def open_stay(conn: Connection, tenant_id: str, admission_id: str) -> dict | None:
    return one(
        conn, 'SELECT * FROM ipd_bed_stays WHERE "tenantId" = :t AND "admissionId" = :a'
        ' AND "releasedAt" IS NULL AND "deletedAt" IS NULL LIMIT 1', t=tenant_id, a=admission_id)


def stays_of(conn: Connection, tenant_id: str, admission_ids: list) -> list[dict]:
    return rows(
        conn, 'SELECT * FROM ipd_bed_stays WHERE "tenantId" = :t AND "deletedAt" IS NULL'
        ' AND "admissionId" = ANY(CAST(:ids AS uuid[])) ORDER BY "allocatedAt" ASC',
        t=tenant_id, ids=admission_ids)


def isolation_rows(conn: Connection, tenant_id: str, ids: list) -> list[dict]:
    return rows(
        conn, 'SELECT "admissionId", precaution FROM ipd_isolation_precautions'
        ' WHERE "tenantId" = :t AND "admissionId" = ANY(CAST(:ids AS uuid[]))'
        ' AND "endedAt" IS NULL AND "deletedAt" IS NULL ORDER BY precaution ASC',
        t=tenant_id, ids=ids)


# ----------------------------------------------------------------------------- patient messages

def patient_contact(conn: Connection, patient_id: str) -> dict | None:
    return one(
        conn, 'SELECT "fullName", email, phone, "preferredLanguage" FROM patients'
        ' WHERE id = :id AND "deletedAt" IS NULL', id=patient_id)


def tenant_name(conn: Connection, tenant_id: str) -> dict | None:
    return one(conn, "SELECT name FROM tenants WHERE id = :id", id=tenant_id)


def branding_timezone(conn: Connection, tenant_id: str) -> dict | None:
    return one(
        conn, 'SELECT timezone FROM branding_settings WHERE "tenantId" = :t'
        ' AND "deletedAt" IS NULL LIMIT 1', t=tenant_id)


# ----------------------------------------------------------------------------- staff

def find_user(conn: Connection, tenant_id: str, user_id: str) -> dict | None:
    return one(
        conn, 'SELECT u.id, u."isActive", r.name AS "roleName" FROM users u LEFT JOIN roles r'
        ' ON r.id = u."roleId" AND r."deletedAt" IS NULL WHERE u.id = :id'
        ' AND u."tenantId" = :t AND u."deletedAt" IS NULL', id=user_id, t=tenant_id)


def profile_of(conn: Connection, user_id: str) -> dict | None:
    return one(
        conn, 'SELECT * FROM user_profiles WHERE "userId" = :u AND "deletedAt" IS NULL LIMIT 1',
        u=user_id)

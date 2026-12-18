"""All SQL for procedure records. Receives an open connection; owns no transactions."""

import json

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.procedure_record.entity.procedure_record_entity import COLUMNS, JSON_COLUMNS, LIVE, SELECT


def to_db(column: str, value):
    return json.dumps(value) if column in JSON_COLUMNS and value is not None else value


def find(conn: Connection, tenant_id: str, record_id: str, lock: bool = False):
    return conn.execute(text(
        f'SELECT {SELECT} FROM procedure_records WHERE id = :id AND "tenantId" = :tenant AND'
        f" {LIVE}" + (" FOR UPDATE" if lock else "")),
        {"id": record_id, "tenant": tenant_id}).mappings().first()


def update_columns(conn: Connection, record_id, values: dict) -> None:
    """`values` maps changed column to its Python value."""
    sets = ", ".join(f'"{c}" = :{c}' for c in values)
    conn.execute(text(f"UPDATE procedure_records SET {sets} WHERE id = :_id"),
                 {**{c: to_db(c, v) for c, v in values.items()}, "_id": record_id})


def patient_linked(conn: Connection, tenant_id: str, patient_id: str) -> bool:
    return conn.execute(text(
        'SELECT 1 FROM patient_tenant_links WHERE "tenantId" = :tenant AND "patientId" ='
        f" :patient AND {LIVE}"), {"tenant": tenant_id, "patient": patient_id}).first() is not None


def branch_of(conn: Connection, table: str, tenant_id: str, row_id):
    found = conn.execute(text(
        f'SELECT "branchId"::text FROM {table} WHERE id = :id AND "tenantId" = :tenant AND'
        f" {LIVE}"), {"id": row_id, "tenant": tenant_id}).first()
    return found[0] if found else None


def set_equipment_status(conn: Connection, tenant_id: str, ids: list, status: str) -> None:
    conn.execute(text(
        'UPDATE procedure_equipment_assets SET status = :status WHERE'
        ' "tenantId" = :tenant AND id = ANY(CAST(:ids AS uuid[])) AND status::text NOT IN'
        f" ('Retired', 'Under Maintenance', :status) AND {LIVE}"),
        {"tenant": tenant_id, "ids": ids, "status": status})


def lock_consumable(conn: Connection, consumable_id, tenant_id):
    return conn.execute(text(
        'SELECT id::text AS id, name, "usageType"::text AS "usageType", "stockQty",'
        ' "minStockLevel", "expiryDate"::text AS "expiryDate", "issuePrice" FROM'
        ' procedure_consumables WHERE id = :id AND "tenantId" = :tenant AND'
        f" {LIVE} FOR UPDATE"),
        {"id": consumable_id, "tenant": tenant_id}).mappings().first()


def set_consumable_stock(conn: Connection, consumable_id, qty, status) -> None:
    conn.execute(text(
        'UPDATE procedure_consumables SET "stockQty" = :qty, status = :status WHERE id = :id'),
        {"qty": qty, "id": consumable_id, "status": status})


def patient_name(conn: Connection, tenant_id: str, patient_id):
    return conn.execute(text(
        'SELECT p."fullName" FROM patient_tenant_links l JOIN patients p ON p.id ='
        ' l."patientId" AND p."deletedAt" IS NULL WHERE l."tenantId" = :tenant AND'
        ' l."patientId" = :patient AND l."deletedAt" IS NULL'),
        {"tenant": tenant_id, "patient": patient_id}).scalar()


def floor_manager_ids(conn: Connection, tenant_id: str, role: str, branch_id) -> list:
    """Those at the record's branch or clinic-wide."""
    branch = "" if not branch_id else (
        ' AND (NOT EXISTS (SELECT 1 FROM user_branch_assignments a WHERE a."userId" = u.id AND'
        ' a."tenantId" = :tenant) OR EXISTS (SELECT 1 FROM user_branch_assignments b WHERE'
        ' b."userId" = u.id AND b."tenantId" = :tenant AND b."branchId" = :branch))')
    return list(conn.execute(text(
        'SELECT u.id::text FROM users u JOIN roles r ON r.id = u."roleId" AND'
        ' r."deletedAt" IS NULL WHERE u."tenantId" = :tenant AND'
        " u.\"userType\"::text = 'TENANT' AND u.\"isActive\" = true AND"
        ' u."deletedAt" IS NULL AND lower(trim(r.name)) = :role' + branch),
        {"tenant": tenant_id, "role": role, "branch": branch_id}).scalars().all())


def insert(conn: Connection, record: dict):
    columns = ", ".join(f'"{c}"' for c in COLUMNS)
    holders = ", ".join(f":{c}" for c in COLUMNS)
    return conn.execute(
        text(f"INSERT INTO procedure_records ({columns}) VALUES ({holders})"
             ' RETURNING id::text, "createdAt", "updatedAt"'),
        {c: to_db(c, record[c]) for c in COLUMNS}).one()


def names_of(conn: Connection, table: str, column: str, tenant_id: str, ids: set) -> list:
    return conn.execute(text(
        f'SELECT id::text, {column} FROM {table} WHERE "tenantId" = :tenant AND'
        f" id = ANY(CAST(:ids AS uuid[])) AND {LIVE}"),
        {"tenant": tenant_id, "ids": list(ids)}).all()


def for_patient(conn: Connection, tenant_id: str, patient_id: str) -> list:
    return [dict(r) for r in conn.execute(text(
        f'SELECT {SELECT} FROM procedure_records r WHERE r."tenantId" = :tenant AND'
        f' r."patientId" = :patient AND r.{LIVE} ORDER BY r."recordDate" DESC,'
        ' r."createdAt" DESC'), {"tenant": tenant_id, "patient": patient_id}).mappings()]


def find_booking_sitting(conn: Connection, tenant_id: str, patient_id: str, case_id,
                         day, record_id, branches):
    """`branches` is the caller's branch scope, only given when searching by date."""
    where = ['s."tenantId" = :tenant', 's."patientId" = :patient', 's."deletedAt" IS NULL']
    params = {"tenant": tenant_id, "patient": patient_id}
    order = ""
    if case_id:
        where.append("s.id = :case")
        params["case"] = case_id
    else:
        claimed = ""
        if record_id:
            claimed = " AND claimed.id != :record"
            params["record"] = record_id
        where += [
            's."scheduledDate" = :day', "s.status::text NOT IN ('Cancelled', 'Not Available')",
            'NOT EXISTS (SELECT 1 FROM procedure_records claimed WHERE'
            ' claimed."procedureScheduledCaseId" = s.id AND claimed."tenantId" = s."tenantId"'
            f' AND claimed."deletedAt" IS NULL{claimed})']
        params["day"] = day
        order = ' ORDER BY s."scheduledTime"'
        if branches is not None:
            where.append('s."branchId" = ANY(CAST(:branches AS uuid[]))')
            params["branches"] = branches
    return conn.execute(text(
        'SELECT s.id::text AS id, s."sourceAppointmentId"::text AS "sourceAppointmentId",'
        ' s."branchId"::text AS "branchId", s."scheduledDate"::text AS "scheduledDate",'
        ' s."scheduledTime"::text AS "scheduledTime", s.status::text AS status,'
        ' s."totalCost", s."additionalServices", s."packageItemIndex",'
        ' s."bookingGroupId"::text AS "bookingGroupId",'
        ' s."procedureBookingId"::text AS "procedureBookingId",'
        ' s."patientPackageId"::text AS "patientPackageId", p.name AS "procedureName",'
        ' p."baseCost", b.name AS "branchName" FROM procedure_scheduled_cases s'
        ' LEFT JOIN procedure_catalog p ON p.id = s."procedureId" AND p."deletedAt" IS NULL'
        ' LEFT JOIN branches b ON b.id = s."branchId" AND b."deletedAt" IS NULL'
        " WHERE " + " AND ".join(where) + order), params).mappings().first()


def booking_siblings(conn: Connection, tenant_id: str, group_id) -> list:
    return conn.execute(text(
        'SELECT id::text, "visitType"::text, status::text FROM appointments WHERE'
        ' "tenantId" = :tenant AND "bookingGroupId" = :group AND "deletedAt" IS NULL'
        ' ORDER BY "createdAt"'),
        {"tenant": tenant_id, "group": group_id}).all()


# ── The read-only account of a performed sitting ─────────────────────────────

def case_logs(conn: Connection, tenant_id: str, case_ids: list) -> list:
    return conn.execute(text(
        'SELECT "entityId", action::text AS action, "actorUserId"::text AS "actorUserId",'
        ' "createdAt", "oldData", "newData" FROM activity_logs WHERE "tenantId" = :tenant AND'
        " \"entityType\" = 'procedure_scheduled_case' AND \"entityId\" = ANY(:ids) AND"
        " action::text IN ('STATUS_CHANGE', 'CREATE') ORDER BY \"createdAt\""),
        {"tenant": tenant_id, "ids": case_ids}).mappings().all()


def records_of_cases(conn: Connection, tenant_id: str, case_ids: list) -> list:
    return [dict(r) for r in conn.execute(text(
        f'SELECT {SELECT} FROM procedure_records WHERE "tenantId" = :tenant AND'
        ' "procedureScheduledCaseId" = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL'),
        {"tenant": tenant_id, "ids": case_ids}).mappings()]


def user_names(conn: Connection, tenant_id: str, ids: list) -> list:
    return conn.execute(text(
        'SELECT u.id::text, u.email, p."firstName", p."lastName" FROM users u LEFT JOIN'
        ' user_profiles p ON p."userId" = u.id AND p."deletedAt" IS NULL WHERE u."tenantId" ='
        ' :tenant AND u.id = ANY(CAST(:ids AS uuid[])) AND u."deletedAt" IS NULL'),
        {"tenant": tenant_id, "ids": ids}).all()


def invoice_of(conn: Connection, tenant_id: str, appointment_id):
    return conn.execute(text(
        'SELECT * FROM patient_invoices WHERE "tenantId" = :tenant AND "appointmentId" ='
        ' :appointment AND "deletedAt" IS NULL LIMIT 1'),
        {"tenant": tenant_id, "appointment": appointment_id}).mappings().first()


def sitting_head(conn: Connection, tenant_id: str, case_id: str):
    return conn.execute(text(
        'SELECT "branchId"::text AS "branchId", "patientId"::text AS "patientId",'
        ' "createdAt" FROM procedure_scheduled_cases WHERE id = :id AND "tenantId" = :tenant'
        ' AND "deletedAt" IS NULL'), {"id": case_id, "tenant": tenant_id}).mappings().first()


def patient_facts(conn: Connection, patient_id: str):
    return conn.execute(text(
        'SELECT "fullName", "patientNumber", phone, gender::text AS gender, "dateOfBirth",'
        ' allergies FROM patients WHERE id = :id AND "deletedAt" IS NULL'),
        {"id": patient_id}).mappings().first()


def consulting_doctor(conn: Connection, tenant_id: str, appointment_id):
    return conn.execute(text(
        'SELECT "doctorId"::text FROM appointments WHERE id = :id AND "tenantId" ='
        ' :tenant AND "deletedAt" IS NULL'),
        {"id": appointment_id, "tenant": tenant_id}).scalar()


def branch_name(conn: Connection, tenant_id: str, branch_id):
    return conn.execute(text(
        'SELECT name FROM branches WHERE id = :id AND "tenantId" = :tenant AND'
        ' "deletedAt" IS NULL'), {"id": branch_id, "tenant": tenant_id}).scalar()


def scoped_sittings(conn: Connection, tenant_id: str, ids: list, branches) -> list:
    where = ['"tenantId" = :tenant', "id = ANY(CAST(:ids AS uuid[]))", '"deletedAt" IS NULL']
    params = {"tenant": tenant_id, "ids": ids}
    if branches is not None:
        where.append('"branchId" = ANY(CAST(:branches AS uuid[]))')
        params["branches"] = branches
    return conn.execute(text(
        "SELECT id::text, status::text FROM procedure_scheduled_cases WHERE "
        + " AND ".join(where)), params).all()

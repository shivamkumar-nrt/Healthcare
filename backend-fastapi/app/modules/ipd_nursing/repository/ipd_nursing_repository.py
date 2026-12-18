"""All SQL for IPD nursing. Receives an open connection; owns no transactions."""

from app.modules.ipd_beds.service import ipd_beds_common_service as common
from app.modules.ipd_clinical.service import ipd_clinical_chart_service as chart
from app.modules.ipd_nursing.entity.ipd_nursing_entity import CARE_PLANS, HANDOVERS, INTAKE_OUTPUT


def insert_io(conn, values: dict):
    return common.insert(conn, INTAKE_OUTPUT, values)


def find_io(conn, tenant_id, admission_id, limit):
    return common.rows(
        conn, f'SELECT * FROM {INTAKE_OUTPUT} WHERE "tenantId" = :t AND "admissionId" = :a'
        ' AND "deletedAt" IS NULL ORDER BY "recordedAt" DESC LIMIT :n',
        t=tenant_id, a=admission_id, n=limit)


def find_plans(conn, tenant_id, admission_id, where: str = "", limit: int = 200):
    return common.rows(
        conn, f'SELECT * FROM {CARE_PLANS} WHERE "tenantId" = :t AND "admissionId" = :a'
        f' AND "deletedAt" IS NULL{where} ORDER BY "createdAt" DESC LIMIT :n',
        t=tenant_id, a=admission_id, n=limit)


def insert_plan(conn, values: dict):
    return common.insert(conn, CARE_PLANS, values)


def lock_plan(conn, tenant_id, plan_id):
    return common.one(
        conn, f'SELECT * FROM {CARE_PLANS} WHERE id = :id AND "tenantId" = :t'
        ' AND "deletedAt" IS NULL FOR UPDATE', id=plan_id, t=tenant_id)


def update_plan(conn, plan: dict, changes: dict):
    return common.update(conn, CARE_PLANS, plan, changes)


def find_handovers(conn, tenant_id, admission_id):
    return common.rows(
        conn, f'SELECT * FROM {HANDOVERS} WHERE "tenantId" = :t AND "admissionId" = :a'
        ' AND "deletedAt" IS NULL ORDER BY "handedOverAt" DESC LIMIT 30',
        t=tenant_id, a=admission_id)


def latest_vital(conn, tenant_id, admission_id):
    return common.one(
        conn, 'SELECT systolic, diastolic, pulse, spo2, temperature, "newsScore",'
        ' "newsBand", "recordedAt" FROM ipd_vital_records WHERE "tenantId" = :t'
        ' AND "admissionId" = :a AND "deletedAt" IS NULL ORDER BY "recordedAt" DESC LIMIT 1',
        t=tenant_id, a=admission_id)


def active_orders(conn, tenant_id, admission_id):
    return common.rows(
        conn, 'SELECT m."medicineName" AS name, concat(m."doseAmount"::float8::text, \' \','
        ' m."doseUnit", \' \', CASE WHEN m."isPrn" THEN \'PRN\' ELSE m.frequency END) AS detail'
        ' FROM ipd_orders o JOIN ipd_order_medications m ON m."orderId" = o.id'
        ' WHERE o."tenantId" = :t AND o."admissionId" = :a AND o.status = \'Active\''
        ' AND o."deletedAt" IS NULL ORDER BY o."orderedAt" DESC LIMIT 8',
        t=tenant_id, a=admission_id)


def count_overdue_doses(conn, tenant_id, admission_id, now):
    return common.one(
        conn, 'SELECT count(*) AS n FROM ipd_medication_administrations'
        ' WHERE "tenantId" = :t AND "admissionId" = :a AND status = \'Pending\''
        ' AND "isPrn" = false AND "scheduledAt" < :now AND "deletedAt" IS NULL',
        now=now, t=tenant_id, a=admission_id)["n"]


def count_high_notes(conn, tenant_id, admission_id):
    return common.one(
        conn, 'SELECT count(*) AS n FROM ipd_nursing_notes WHERE "tenantId" = :t'
        ' AND "admissionId" = :a AND priority = \'High\' AND "deletedAt" IS NULL',
        t=tenant_id, a=admission_id)["n"]


def patient_allergies(conn, patient_id):
    return common.one(conn, "SELECT allergies FROM patients WHERE id = :p", p=patient_id)


def insert_handover(conn, values: dict):
    return common.insert(conn, HANDOVERS, values)


def find_chart_row(conn, table: str, tenant_id, row_id):
    return common.one(
        conn, f'SELECT * FROM {table} WHERE id = :id AND "tenantId" = :t AND "deletedAt" IS NULL',
        id=row_id, t=tenant_id)


def mark_acknowledged(conn, table: str, row_id, user_id, at):
    return common.one(
        conn, f'UPDATE {table} SET "acknowledgedByUserId" = :u, "acknowledgedAt" = :at,'
        ' "updatedAt" = now() WHERE id = :id AND "acknowledgedByUserId" IS NULL RETURNING id',
        u=user_id, at=at, id=row_id)


def set_vitals_frequency(conn, admission_id, every) -> None:
    conn.exec_driver_sql(
        'UPDATE ipd_admissions SET "vitalsEveryMinutes" = %(every)s, "updatedAt" = now()'
        " WHERE id = %(id)s", {"every": every, "id": admission_id})


def worklist_admissions(conn, where: list, params: dict):
    return common.rows(
        conn, 'SELECT admission.*, patient."fullName" AS patient_name,'
        ' patient."patientNumber" AS patient_number, bed.id AS joined_bed_id,'
        ' bed."bedNumber" AS bed_number, ward.name AS ward_name FROM ipd_admissions admission'
        ' LEFT JOIN patients patient ON patient.id = admission."patientId"'
        ' AND patient."deletedAt" IS NULL' + chart.WARD_JOINS +
        f" WHERE {' AND '.join(where)} LIMIT 500", **params)


_IN_SCOPE = '"tenantId" = :t AND "admissionId" = ANY(CAST(:ids AS uuid[]))'


def _by(conn, sql: str, tenant_id, ids, **extra) -> dict:
    return {r["admissionId"]: r
            for r in common.rows(conn, sql, t=tenant_id, ids=ids, **extra)}


def latest_vitals_by_admission(conn, tenant_id, ids):
    return _by(
        conn, 'SELECT DISTINCT ON ("admissionId") "admissionId", "newsScore", "newsBand",'
        f' "recordedAt" FROM ipd_vital_records WHERE {_IN_SCOPE} AND "deletedAt" IS NULL'
        ' ORDER BY "admissionId", "recordedAt" DESC', tenant_id, ids)


def doses_by_admission(conn, tenant_id, ids, now, soon):
    return _by(
        conn, 'SELECT "admissionId", count(*) FILTER (WHERE "scheduledAt" < :now) AS overdue,'
        ' count(*) FILTER (WHERE "scheduledAt" >= :now AND "scheduledAt" <= :soon) AS soon'
        f" FROM ipd_medication_administrations WHERE {_IN_SCOPE} AND status = 'Pending'"
        ' AND "isPrn" = false AND "deletedAt" IS NULL GROUP BY "admissionId"',
        tenant_id, ids, now=now, soon=soon)


def alerts_by_admission(conn, tenant_id, ids):
    return _by(
        conn, f'SELECT "admissionId", count(*) AS n FROM ipd_nursing_notes WHERE {_IN_SCOPE}'
        " AND priority = 'High' AND \"acknowledgedByUserId\" IS NULL"
        ' AND "deletedAt" IS NULL GROUP BY "admissionId"', tenant_id, ids)


def handovers_by_admission(conn, tenant_id, ids):
    return _by(
        conn, 'SELECT DISTINCT ON ("admissionId") "admissionId",'
        ' ("acknowledgedByUserId" IS NOT NULL) AS acknowledged FROM ipd_handovers'
        f' WHERE {_IN_SCOPE} AND "deletedAt" IS NULL'
        ' ORDER BY "admissionId", "handedOverAt" DESC', tenant_id, ids)


def overdue_plans_by_admission(conn, tenant_id, ids, today):
    return _by(
        conn, f'SELECT "admissionId", count(*) AS n FROM ipd_care_plans WHERE {_IN_SCOPE}'
        " AND status = 'Active' AND \"reviewDue\" < :today AND \"deletedAt\" IS NULL"
        ' GROUP BY "admissionId"', tenant_id, ids, today=today)

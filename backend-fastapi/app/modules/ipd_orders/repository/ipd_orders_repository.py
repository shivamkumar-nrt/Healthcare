"""All SQL for IPD orders. Receives an open connection; owns no transactions."""

from sqlalchemy import text

from app.modules.ipd_beds.service import ipd_beds_common_service as common
from app.modules.ipd_orders.entity.ipd_orders_entity import (
    CHARGE_TABLE, DOSE_TABLE, INVESTIGATION_TABLE, MEDICATION_TABLE, ORDER_TABLE)


# -- reads --

def find_admission(conn, where: list, params: dict):
    return common.one(conn, f"SELECT * FROM ipd_admissions WHERE {' AND '.join(where)}", **params)


def search_medicines(conn, tenant: str, like: str) -> list:
    return common.rows(
        conn, 'SELECT * FROM pharmacy_medicines WHERE "tenantId" = :t AND "isActive"'
        ' AND "deletedAt" IS NULL AND (name ILIKE :q OR "genericName" ILIKE :q)'
        " ORDER BY name LIMIT 20", t=tenant, q=like)


def search_tests(conn, tenant: str, like: str) -> list:
    return common.rows(
        conn, 'SELECT * FROM lab_tests WHERE "tenantId" = :t AND "isActive"'
        ' AND (name ILIKE :q OR "shortName" ILIKE :q) ORDER BY name LIMIT 20',
        t=tenant, q=like)


def find_medicine(conn, tenant: str, medicine_id: str):
    return common.one(
        conn, 'SELECT * FROM pharmacy_medicines WHERE id = :i AND "tenantId" = :t AND "isActive"'
        ' AND "deletedAt" IS NULL', i=medicine_id, t=tenant)


def patient_allergies(conn, patient_id):
    return common.one(conn, 'SELECT allergies FROM patients WHERE id = :i AND "deletedAt"'
                            ' IS NULL', i=patient_id)


def running_medications(conn, tenant: str, admission_id) -> list:
    return common.rows(
        conn, 'SELECT m."orderId", m."medicineId", m."medicineName", m."genericName",'
        " p.composition FROM ipd_order_medications m"
        ' JOIN ipd_orders o ON o.id = m."orderId" AND o."deletedAt" IS NULL'
        ' LEFT JOIN pharmacy_medicines p ON p.id = m."medicineId" AND p."deletedAt" IS NULL'
        ' WHERE m."tenantId" = :t AND m."deletedAt" IS NULL AND o."admissionId" = :a'
        " AND o.status IN ('Active','Held') ORDER BY o.\"orderedAt\", m.id",
        t=tenant, a=admission_id)


def interaction_rules(conn, tenant: str) -> list:
    return common.rows(
        conn, 'SELECT * FROM pharmacy_drug_interactions WHERE "tenantId" = :t AND "isActive"'
        ' AND "deletedAt" IS NULL', t=tenant)


def investigation_links(conn, tenant: str, order_ids: list) -> list:
    return common.rows(
        conn, 'SELECT * FROM ipd_order_investigations WHERE "tenantId" = :t AND "orderId" ='
        ' ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL', t=tenant, ids=order_ids)


def lab_order_status(conn, tenant: str, lab_order_id):
    return common.one(conn, 'SELECT status FROM lab_orders WHERE id = :i AND "tenantId" = :t',
                      i=lab_order_id, t=tenant)


def lab_order_items(conn, lab_order_id) -> list:
    return common.rows(conn, 'SELECT * FROM lab_order_items WHERE "orderId" = :i',
                       i=lab_order_id)


def lab_item_results(conn, item_id) -> list:
    return common.rows(
        conn, 'SELECT "paramName" AS parameter, value, unit, "refRange", flag'
        ' FROM lab_result_entries WHERE "orderItemId" = :i', i=item_id)


def order_medications(conn, tenant: str, order_ids: list) -> list:
    return common.rows(
        conn, 'SELECT * FROM ipd_order_medications WHERE "tenantId" = :t AND "orderId" ='
        ' ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL', t=tenant, ids=order_ids)


def dose_counts(conn, tenant: str, order_ids: list) -> list:
    return common.rows(
        conn, 'SELECT "orderId", status, count(*) AS n, min("scheduledAt") AS next'
        ' FROM ipd_medication_administrations WHERE "tenantId" = :t AND "orderId" ='
        ' ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL GROUP BY "orderId", status',
        t=tenant, ids=order_ids)


def staff_profiles(conn, user_ids: list) -> list:
    return common.rows(
        conn, 'SELECT "userId", "firstName", "lastName" FROM user_profiles'
        ' WHERE "userId" = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL',
        ids=user_ids)


def find_order(conn, tenant: str, order_id: str, lock: bool = False):
    return common.one(
        conn, 'SELECT * FROM ipd_orders WHERE id = :i AND "tenantId" = :t AND "deletedAt"'
        f" IS NULL{' FOR UPDATE' if lock else ''}", i=order_id, t=tenant)


def admission_orders(conn, tenant: str, admission_id: str) -> list:
    return common.rows(
        conn, 'SELECT * FROM ipd_orders WHERE "tenantId" = :t AND "admissionId" = :a'
        ' AND "deletedAt" IS NULL ORDER BY "orderedAt" DESC LIMIT 500',
        t=tenant, a=admission_id)


def open_doctor_visit(conn, tenant: str, admission_id: str, doctor_id: str):
    return common.one(
        conn, 'SELECT id FROM ipd_doctor_visits WHERE "tenantId" = :t AND "admissionId" = :a'
        ' AND "doctorId" = :d AND "endedAt" IS NULL AND "deletedAt" IS NULL LIMIT 1',
        t=tenant, a=admission_id, d=doctor_id)


def lab_tests_by_ids(conn, tenant: str, ids: list) -> list:
    return common.rows(
        conn, 'SELECT * FROM lab_tests WHERE "tenantId" = :t AND "isActive"'
        " AND id = ANY(:ids)", t=tenant, ids=ids)


def final_bill_issued(conn, admission_id):
    return common.one(
        conn, 'SELECT id FROM ipd_bills WHERE "admissionId" = :a AND "billType" = \'Final\''
        ' AND status = \'Issued\' AND "deletedAt" IS NULL LIMIT 1', a=admission_id)


def find_investigation(conn, tenant: str, order_id: str):
    return common.one(
        conn, 'SELECT * FROM ipd_order_investigations WHERE "orderId" = :o AND "tenantId" = :t'
        ' AND "deletedAt" IS NULL LIMIT 1', o=order_id, t=tenant)


def billed_lab_charge(conn, tenant: str, admission_id, prefix: str):
    return common.one(
        conn, 'SELECT id FROM ipd_charges WHERE "tenantId" = :t AND "admissionId" = :a'
        ' AND "sourceType" = \'ipd_lab\' AND status = \'Billed\' AND "deletedAt" IS NULL'
        ' AND starts_with("sourceKey", :prefix) LIMIT 1', t=tenant, a=admission_id,
        prefix=prefix)


def lab_charges(conn, tenant: str, admission_id, prefix: str) -> list:
    return common.rows(
        conn, 'SELECT * FROM ipd_charges WHERE "tenantId" = :t AND "admissionId" = :a'
        ' AND "sourceType" = \'ipd_lab\' AND "deletedAt" IS NULL'
        ' AND starts_with("sourceKey", :prefix)', t=tenant, a=admission_id, prefix=prefix)


def order_medication(conn, tenant: str, order_id: str):
    return common.one(
        conn, 'SELECT * FROM ipd_order_medications WHERE "orderId" = :o AND "tenantId" = :t'
        ' AND "deletedAt" IS NULL LIMIT 1', o=order_id, t=tenant)


# -- writes --

def lock_admission(conn, admission_id) -> None:
    conn.execute(text("SELECT id FROM ipd_admissions WHERE id = :i FOR UPDATE"),
                 {"i": admission_id})


def insert_order(conn, values: dict):
    return common.insert(conn, ORDER_TABLE, values)


def insert_medication(conn, values: dict):
    return common.insert(conn, MEDICATION_TABLE, values)


def insert_investigation(conn, values: dict):
    return common.insert(conn, INVESTIGATION_TABLE, values)


def insert_charge(conn, values: dict):
    return common.insert(conn, CHARGE_TABLE, values)


def insert_dose(conn, values: dict):
    return common.insert(conn, DOSE_TABLE, values)


def update_order(conn, order: dict, changes: dict):
    return common.update(conn, ORDER_TABLE, order, changes)


def generate_doses(conn, order_id: str, times: list) -> int:
    """Writes the dose chart rows for an order; `times` are naive UTC."""
    return len(conn.execute(text(
        'INSERT INTO ipd_medication_administrations ("tenantId","branchId","admissionId",'
        '"patientId","orderId","medicineId","medicationName",route,"doseAmount","doseUnit",'
        '"isHighAlert","scheduledAt",status,"createdByUserId")'
        ' SELECT o."tenantId", o."branchId", o."admissionId", o."patientId", o.id,'
        ' m."medicineId", m."medicineName", m.route, m."doseAmount", m."doseUnit",'
        ' m."isHighAlert", t.at, \'Pending\', o."orderedByUserId"'
        ' FROM ipd_orders o JOIN ipd_order_medications m ON m."orderId" = o.id'
        " CROSS JOIN unnest(CAST(:times AS timestamp[])) AS t(at) WHERE o.id = :order"
        ' ON CONFLICT ("orderId","scheduledAt") WHERE "orderId" IS NOT NULL AND "isPrn" = false'
        " AND status <> 'Cancelled' AND \"deletedAt\" IS NULL DO NOTHING RETURNING id"),
        {"order": order_id, "times": times}).all())


def cancel_pending_doses(conn, order_id: str) -> int:
    return len(conn.execute(text(
        'UPDATE ipd_medication_administrations SET status = \'Cancelled\', "updatedAt" ='
        ' now() WHERE "orderId" = :o AND status = \'Pending\' AND "isPrn" = false'
        " RETURNING id"), {"o": order_id}).all())


# -- the hourly top-up --

def schedulable_orders(conn) -> list:
    return common.rows(
        conn, 'SELECT o.id AS "orderId", o."tenantId", o."startAt", o."stopAt", m.frequency,'
        ' m."durationDays" FROM ipd_orders o'
        ' JOIN ipd_order_medications m ON m."orderId" = o.id'
        ' JOIN ipd_admissions a ON a.id = o."admissionId"'
        " WHERE o.status = 'Active' AND m.\"isPrn\" = false AND a.status = 'Active'"
        ' AND o."deletedAt" IS NULL')


def pending_dose(conn, order_id):
    return common.one(
        conn, 'SELECT id FROM ipd_medication_administrations WHERE "orderId" = :o'
        " AND status = 'Pending' LIMIT 1", o=order_id)


def complete_order(conn, order_id, entry_json: str) -> None:
    conn.execute(text(
        "UPDATE ipd_orders SET status = 'Completed', \"updatedAt\" = now(),"
        ' "statusHistory" = "statusHistory" || CAST(:entry AS jsonb)'
        " WHERE id = :o AND status = 'Active'"),
        {"o": order_id, "entry": entry_json})

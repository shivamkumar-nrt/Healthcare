"""All SQL for diet and nutrition (diet types, orders, meal chart, kitchen slip)."""

from app.core import ipd_second as db
from app.modules.ipd_diet.entity.ipd_diet_entity import MEALS_TABLE, ORDERS_TABLE, TYPES_TABLE


def list_types(conn, tenant: str, include_all: bool) -> list[dict]:
    return db.rows(
        conn, 'SELECT * FROM ipd_diet_types WHERE "tenantId" = :t AND "deletedAt" IS NULL'
        + ("" if include_all else ' AND "isActive"') + " ORDER BY name", t=tenant)


def find_type(conn, tenant: str, type_id: str) -> dict | None:
    return db.row(conn, 'SELECT * FROM ipd_diet_types WHERE id = :i AND "tenantId" = :t AND'
                        ' "deletedAt" IS NULL', i=type_id, t=tenant)


def save_type(conn, before: dict, changes: dict) -> dict:
    return db.save(conn, TYPES_TABLE, before, changes)


def insert_type(conn, values: dict):
    return db.insert(conn, TYPES_TABLE, values)


def active_custom_type(conn, tenant: str, code: str) -> dict | None:
    return db.row(conn, 'SELECT code, name FROM ipd_diet_types WHERE "tenantId" = :t AND'
                        ' code = :c AND "isActive" AND "deletedAt" IS NULL', t=tenant, c=code)


def free_text_orders(conn, tenant: str, admission_ids: list[str]) -> list[dict]:
    return db.rows(conn, 'SELECT "admissionId", instruction FROM ipd_orders WHERE "tenantId"'
                         ' = :t AND "admissionId" = ANY(CAST(:ids AS uuid[])) AND'
                         ' "orderType" = \'Diet\' AND status = \'Active\' AND "deletedAt" IS'
                         ' NULL ORDER BY "orderedAt" DESC', t=tenant, ids=admission_ids)


def orders(conn, tenant: str, admission_id: str) -> list[dict]:
    return db.rows(conn, 'SELECT * FROM ipd_diet_orders WHERE "tenantId" = :t AND "admissionId"'
                         ' = :a AND "deletedAt" IS NULL ORDER BY "orderedAt" DESC',
                   t=tenant, a=admission_id)


def meals_since(conn, tenant: str, admission_id: str, since: str) -> list[dict]:
    return db.rows(conn, 'SELECT * FROM ipd_diet_meals WHERE "tenantId" = :t AND'
                         ' "admissionId" = :a AND "mealDate" >= :d AND "deletedAt" IS NULL',
                   t=tenant, a=admission_id, d=since)


def patient_allergies(conn, patient_id):
    return db.scalar(conn, 'SELECT allergies FROM patients WHERE id = :i AND'
                           ' "deletedAt" IS NULL', i=patient_id)


def lock_admission(conn, admission_id: str) -> None:
    db.rows(conn, "SELECT id FROM ipd_admissions WHERE id = :i FOR UPDATE", i=admission_id)


def admission_status(conn, admission_id: str):
    return db.scalar(conn, 'SELECT status FROM ipd_admissions WHERE id = :i AND'
                           ' "deletedAt" IS NULL', i=admission_id)


def save_order(conn, before: dict, changes: dict) -> dict:
    return db.save(conn, ORDERS_TABLE, before, changes)


def insert_order(conn, values: dict):
    return db.insert(conn, ORDERS_TABLE, values)


def link_replaced(conn, old_id, new_id) -> None:
    db.rows(conn, 'UPDATE ipd_diet_orders SET "replacedById" = :n, "updatedAt" = now()'
                  " WHERE id = :i RETURNING id", n=new_id, i=old_id)


def order_by_id(conn, order_id):
    return db.row(conn, "SELECT * FROM ipd_diet_orders WHERE id = :i", i=order_id)


def find_meal(conn, tenant: str, admission_id: str, meal_date: str, meal: str) -> dict | None:
    return db.row(conn, 'SELECT * FROM ipd_diet_meals WHERE "tenantId" = :t AND'
                        ' "admissionId" = :a AND "mealDate" = :d AND meal = :m AND'
                        ' "deletedAt" IS NULL LIMIT 1', t=tenant, a=admission_id,
                  d=meal_date, m=meal)


def save_meal(conn, before: dict, changes: dict) -> dict:
    return db.save(conn, MEALS_TABLE, before, changes)


def insert_meal(conn, values: dict):
    return db.insert(conn, MEALS_TABLE, values)


def meal_by_id(conn, meal_id):
    return db.row(conn, "SELECT * FROM ipd_diet_meals WHERE id = :i", i=meal_id)


def active_admissions(conn, tenant: str, branches: list[str]) -> list[dict]:
    return db.rows(conn, 'SELECT a.id, a."admissionNumber", a."patientId", a."bedId",'
                         ' b."bedNumber", w.id AS "wardId", w.name AS "wardName"'
                         " FROM ipd_admissions a LEFT JOIN hospital_beds b ON b.id ="
                         ' a."bedId" AND b."tenantId" = a."tenantId" LEFT JOIN'
                         ' procedure_rooms r ON r.id = b."roomId" LEFT JOIN'
                         ' hospital_wards w ON w.id = r."wardId" WHERE a."tenantId" ='
                         ' :t AND a."branchId" = ANY(CAST(:b AS uuid[])) AND a.status'
                         " = 'Active' AND a.\"deletedAt\" IS NULL",
                   t=tenant, b=branches)


def active_orders(conn, tenant: str, admission_ids: list[str]) -> list[dict]:
    return db.rows(
        conn, 'SELECT * FROM ipd_diet_orders WHERE "tenantId" = :t AND "admissionId" ='
              ' ANY(CAST(:ids AS uuid[])) AND status = \'Active\' AND "deletedAt" IS NULL',
        t=tenant, ids=admission_ids)


def patients_with_allergies(conn, patient_ids: list[str]) -> list[dict]:
    return db.rows(
        conn, 'SELECT id, "fullName", allergies FROM patients WHERE id ='
              ' ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL', ids=patient_ids)

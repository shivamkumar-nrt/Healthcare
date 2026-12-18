"""All SQL for the IPD AI scribe. Receives an open connection; owns no transactions."""

from app.core import ipd_second as db
from app.modules.ipd_ai.entity.ipd_ai_entity import DRAFTS_TABLE, SETTINGS_TABLE


def find_provider_settings(conn):
    return db.row(conn, 'SELECT * FROM ai_provider_settings WHERE "tenantId" IS NULL'
                        ' AND "deletedAt" IS NULL LIMIT 1')


# -- Medicine matching and safety --

def search_medicines(conn, tenant_id, like):
    return db.rows(conn, 'SELECT id, name, "genericName", strength, "dosageForm"'
                         ' FROM pharmacy_medicines WHERE "tenantId" = :t AND "isActive"'
                         ' AND "deletedAt" IS NULL AND (name ILIKE :like OR'
                         ' "genericName" ILIKE :like) ORDER BY name LIMIT 20',
                   t=tenant_id, like=like)


def find_medicine(conn, tenant_id, medicine_id):
    return db.row(conn, 'SELECT * FROM pharmacy_medicines WHERE id = :i AND "tenantId" = :t'
                        ' AND "isActive" AND "deletedAt" IS NULL', i=medicine_id, t=tenant_id)


def find_patient_allergies(conn, patient_id):
    return db.row(conn, 'SELECT allergies FROM patients WHERE id = :i AND "deletedAt" IS NULL',
                  i=patient_id)


def find_active_medications(conn, tenant_id, admission_id):
    return db.rows(
        conn, 'SELECT m."orderId", m."medicineId", m."medicineName", m."genericName",'
              ' p.composition FROM ipd_order_medications m'
              ' JOIN ipd_orders o ON o.id = m."orderId" AND o."deletedAt" IS NULL'
              ' LEFT JOIN pharmacy_medicines p ON p.id = m."medicineId" AND p."deletedAt" IS NULL'
              ' WHERE m."tenantId" = :t AND o."admissionId" = :a AND m."deletedAt" IS NULL'
              " AND o.status IN ('Active', 'Held')", t=tenant_id, a=admission_id)


def find_interaction_rules(conn, tenant_id):
    return db.rows(conn, 'SELECT * FROM pharmacy_drug_interactions WHERE "tenantId" = :t'
                         ' AND "isActive" AND "deletedAt" IS NULL', t=tenant_id)


# -- Feature switch --

def find_feature_toggles(conn, tenant_id):
    return db.row(conn, 'SELECT "featureToggles" FROM ai_reporting_settings'
                        ' WHERE "tenantId" = :t AND "deletedAt" IS NULL', t=tenant_id)


def insert_default_settings(conn, values: dict):
    return db.insert(conn, SETTINGS_TABLE, values)


# -- Prompt context --

def find_prompt_medicines(conn, tenant_id, admission_id):
    return db.rows(
        conn, 'SELECT m."medicineName", m."doseAmount", m."doseUnit", m.frequency'
              ' FROM ipd_order_medications m JOIN ipd_orders o ON o.id = m."orderId"'
              ' AND o."deletedAt" IS NULL WHERE m."tenantId" = :t AND o."admissionId" = :a'
              " AND o.status IN ('Active', 'Held') AND m.\"deletedAt\" IS NULL",
        t=tenant_id, a=admission_id)


def latest_vitals(conn, tenant_id, admission_id):
    return db.row(conn, 'SELECT * FROM ipd_vital_records WHERE "tenantId" = :t AND'
                        ' "admissionId" = :a AND "deletedAt" IS NULL'
                        ' ORDER BY "recordedAt" DESC LIMIT 1', t=tenant_id, a=admission_id)


def recent_signed_notes(conn, tenant_id, admission_id):
    return db.rows(conn, 'SELECT assessment, plan FROM ipd_clinical_notes WHERE "tenantId" = :t'
                         ' AND "admissionId" = :a AND status = \'Signed\' AND NOT "isPrivate"'
                         ' AND "deletedAt" IS NULL ORDER BY "signedAt" DESC LIMIT 2',
                   t=tenant_id, a=admission_id)


def ward_and_allergies(conn, admission_id):
    return db.row(
        conn, 'SELECT w.name AS ward, p.allergies FROM ipd_admissions a'
              ' LEFT JOIN patients p ON p.id = a."patientId" AND p."deletedAt" IS NULL'
              ' LEFT JOIN hospital_beds b ON b.id = a."bedId" AND b."deletedAt" IS NULL'
              ' LEFT JOIN procedure_rooms r ON r.id = b."roomId" AND r."deletedAt" IS NULL'
              ' LEFT JOIN hospital_wards w ON w.id = r."wardId" AND w."deletedAt" IS NULL'
              " WHERE a.id = :a", a=admission_id)


def find_lab_tests(conn, tenant_id, like):
    return db.rows(conn, 'SELECT id, name FROM lab_tests WHERE "tenantId" = :t AND "isActive"'
                         ' AND (name ILIKE :like OR'
                         ' "shortName" ILIKE :like) ORDER BY name LIMIT 3',
                   t=tenant_id, like=like)


# -- Drafts --

def insert_draft(conn, values: dict):
    return db.insert(conn, DRAFTS_TABLE, values)


def find_drafts(conn, tenant_id, admission_id, user_id):
    return db.rows(conn, f'SELECT * FROM {DRAFTS_TABLE} WHERE "tenantId" = :t AND'
                         ' "admissionId" = :a AND "createdByUserId" = :u AND status = \'Draft\''
                         ' AND "deletedAt" IS NULL ORDER BY "createdAt" DESC LIMIT 20',
                   t=tenant_id, a=admission_id, u=user_id)


def find_draft(conn, tenant_id, draft_id, lock: str = ""):
    return db.row(conn, f'SELECT * FROM {DRAFTS_TABLE} WHERE id = :i AND "tenantId" = :t'
                        f' AND "deletedAt" IS NULL{lock}', i=draft_id, t=tenant_id)


def save_draft(conn, row: dict, changes: dict):
    return db.save(conn, DRAFTS_TABLE, row, changes)

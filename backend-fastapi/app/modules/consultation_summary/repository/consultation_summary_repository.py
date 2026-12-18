"""All SQL for the consultation summary. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.core import ipd_second as ipd
from app.modules.appointments.repository import appointments_repository as db
from app.modules.appointments.entity.appointments_entity import DOCTOR_ROLE_SQL
from app.modules.consultation_summary.entity.consultation_summary_entity import JSON_COLUMNS


# -- summary view / print ------------------------------------------------------------------

def branding(conn: Connection, tenant: str):
    return db.one(conn, 'SELECT * FROM branding_settings WHERE "tenantId" = :t'
                        ' AND "deletedAt" IS NULL LIMIT 1', {"t": tenant}) or {}


def branches(conn: Connection, tenant: str):
    return db.rows(
        conn, 'SELECT * FROM branches WHERE "tenantId" = :t AND "isActive" = true'
              ' AND "deletedAt" IS NULL ORDER BY "isPrimary" DESC, name ASC LIMIT 2', {"t": tenant})


def consultants(conn: Connection, tenant: str):
    return conn.execute(text(
        'SELECT p."firstName", p."lastName" FROM users u'
        ' LEFT JOIN roles r ON r.id = u."roleId" AND r."deletedAt" IS NULL'
        ' LEFT JOIN user_profiles p ON p."userId" = u.id AND p."deletedAt" IS NULL'
        ' WHERE u."tenantId" = :t AND u."deletedAt" IS NULL AND u."isActive" = true'
        f" AND u.\"userType\" = 'TENANT' AND {DOCTOR_ROLE_SQL}"
        ' ORDER BY p."firstName" ASC LIMIT 8'), {"t": tenant}).mappings().all()


def diagnosis_grading(conn: Connection, tenant: str, appointment_id):
    return db.one(
        conn, 'SELECT * FROM appointment_diagnosis_gradings WHERE "tenantId" = :t'
              ' AND "appointmentId" = :a AND "deletedAt" IS NULL ORDER BY "updatedAt" DESC LIMIT 1',
        {"t": tenant, "a": appointment_id})


def latest_assessment(conn: Connection, tenant: str, patient_id, appointment_id):
    return db.one(
        conn, 'SELECT * FROM patient_diagnosis_assessments WHERE "patientId" = :p AND'
              ' "tenantId" = :t AND "appointmentId" = :a AND "deletedAt" IS NULL'
              ' ORDER BY "assessedAt" DESC, "createdAt" DESC LIMIT 1',
        {"p": patient_id, "t": tenant, "a": appointment_id})


def layout_setting(conn: Connection, tenant: str):
    return db.one(conn, 'SELECT "printTemplate", sections FROM consultation_layout_settings'
                        ' WHERE "tenantId" = :t AND "deletedAt" IS NULL LIMIT 1', {"t": tenant})


# -- prescription notification ------------------------------------------------------------

def set_prescription_notice_action(conn: Connection, facts: dict, appointment_id: str) -> None:
    conn.execute(text(
        "UPDATE patient_notifications SET \"actionLabel\" = 'View prescription',"
        ' "actionUrl" = \'/prescriptions\' WHERE "patientId" = :patient AND'
        ' "tenantId" = :tenant AND "entityType" = \'patient_prescription_ready\''
        ' AND "entityId" = :entity AND "deletedAt" IS NULL'),
        {"patient": facts["patient"], "tenant": facts["tenant"], "entity": appointment_id})


# -- AI -----------------------------------------------------------------------------------

def feature_toggles_row(conn: Connection, tenant: str):
    return conn.execute(text(
        'SELECT "featureToggles" FROM ai_reporting_settings WHERE "tenantId" = :t'
        ' AND "deletedAt" IS NULL'), {"t": tenant}).first()


def insert_ai_settings(conn: Connection, tenant: str, scopes: str, features: str) -> None:
    conn.execute(text(
        'INSERT INTO ai_reporting_settings ("tenantId", enabled, "dataScopes",'
        ' "featureToggles") VALUES (:t, true, CAST(:s AS jsonb), CAST(:f AS jsonb))'),
        {"t": tenant, "s": scopes, "f": features})


def patient_profile(conn: Connection, tenant: str, appointment_id: str):
    return conn.execute(text(
        'SELECT a."patientId" AS id, p."dateOfBirth", p.gender, p.notes FROM appointments a'
        ' LEFT JOIN patients p ON p.id = a."patientId" AND p."deletedAt" IS NULL'
        ' WHERE a.id = :id AND a."tenantId" = :t AND a."deletedAt" IS NULL'),
        {"id": appointment_id, "t": tenant}).mappings().first()


def appointment_exists(conn: Connection, tenant: str, appointment_id: str):
    return db.one(conn, 'SELECT id FROM appointments WHERE id = :id AND "tenantId" = :t AND "deletedAt" IS NULL',
                  {"id": appointment_id, "t": tenant})


def stocked_medicine(conn: Connection, tenant: str, medicine_id: str):
    return conn.execute(text(
        'SELECT "genericName", strength, "dosageForm", category FROM pharmacy_medicines'
        ' WHERE id = :id AND "tenantId" = :t AND "deletedAt" IS NULL'),
        {"id": medicine_id, "t": tenant}).mappings().first()


def gemini_report_model(conn: Connection):
    return conn.execute(text(
        'SELECT "geminiReportModel" FROM ai_provider_settings WHERE "tenantId" IS NULL'
        ' AND "deletedAt" IS NULL LIMIT 1')).scalar()


# -- audio --------------------------------------------------------------------------------

def gemini_structured_model_row(conn: Connection):
    return ipd.row(conn, 'SELECT "geminiStructuredModel" FROM ai_provider_settings WHERE'
                         ' "tenantId" IS NULL AND "deletedAt" IS NULL LIMIT 1')


def patient_record(conn: Connection, patient: str):
    return ipd.row(conn, 'SELECT "dateOfBirth", gender, "bloodGroup", allergies,'
                         ' "medicalHistory", "currentMedications" FROM patients WHERE'
                         ' id = :p AND "deletedAt" IS NULL LIMIT 1', p=patient)


def recent_prescriptions(conn: Connection, tenant: str, patient: str):
    return ipd.rows(
        conn, 'SELECT p.diagnosis, p."additionalNotes", a."appointmentDate", a.reason,'
              ' i.medication, i.dosage, i.frequency FROM appointment_prescriptions p'
              ' LEFT JOIN appointments a ON a.id = p."appointmentId"'
              ' LEFT JOIN appointment_prescription_items i ON i."prescriptionId" = p.id'
              ' WHERE p."tenantId" = :t AND p."patientId" = :p AND p."deletedAt" IS NULL'
              ' ORDER BY COALESCE(p."prescribedAt", a."appointmentDate"::timestamptz,'
              ' p."createdAt") DESC LIMIT 20', t=tenant, p=patient)


def recent_vitals(conn: Connection, tenant: str, patient: str):
    return ipd.rows(
        conn, 'SELECT v.bp, v.pulse, v.temp, v.spo2, v.weight, a."appointmentDate"'
              ' FROM appointment_vitals v LEFT JOIN appointments a ON'
              ' a.id = v."appointmentId" WHERE v."tenantId" = :t AND v."patientId" = :p'
              ' AND v."deletedAt" IS NULL ORDER BY COALESCE(a."appointmentDate"'
              '::timestamptz, v."createdAt") DESC LIMIT 3', t=tenant, p=patient)


def schedule_sessions(conn: Connection, tenant: str, scope: dict):
    return ipd.rows(
        conn, 'SELECT sc.id AS "scheduleId", se.id AS "scheduleSessionId", se.day,'
              ' se."startTime", se."endTime", se."slotDuration",'
              ' se."maxPatientsPerSlot", se.frequency, sc."createdAt" AS'
              ' "scheduleCreatedAt" FROM schedules sc INNER JOIN schedule_sessions se'
              ' ON se."scheduleId" = sc.id WHERE sc."tenantId" = :t AND'
              ' sc."doctorId" = :d AND sc."branchId" = :b AND sc."departmentId" = :dep'
              ' AND sc."isArchived" = false AND sc."deletedAt" IS NULL AND'
              " se.type = :v AND se.status = 'active' AND se.\"deletedAt\" IS NULL",
        t=tenant, d=scope["doctorId"], b=scope["branchId"], dep=scope["departmentId"],
        v=scope["visitType"])


def session_breaks(conn: Connection, ids: str):
    return ipd.rows(
        conn, 'SELECT "sessionId", "startTime", "endTime" FROM'
              ' schedule_session_breaks WHERE "sessionId" = ANY(CAST(:ids AS uuid[]))'
              ' AND "deletedAt" IS NULL', ids=ids)


def booked_slots(conn: Connection, tenant: str, doctor_id, start: str, end: str):
    return ipd.rows(
        conn, 'SELECT "appointmentDate", "startTime", "endTime" FROM appointments'
              ' WHERE "tenantId" = :t AND "doctorId" = :d AND "appointmentDate"'
              " BETWEEN :s AND :e AND status IN ('scheduled', 'checked_in',"
              " 'in_consultation') AND \"deletedAt\" IS NULL",
        t=tenant, d=doctor_id, s=start, e=end)


def leave_requests(conn: Connection, tenant: str, doctor_id, start: str, end: str):
    return ipd.rows(
        conn, 'SELECT "startDate", "endDate" FROM schedule_leave_requests WHERE'
              ' "tenantId" = :t AND "doctorId" = :d AND status IN (\'Pending\','
              ' \'Approved\') AND "deletedAt" IS NULL AND "startDate" <= :e AND'
              ' "endDate" >= :s', t=tenant, d=doctor_id, s=start, e=end)


def appointment_scope(conn: Connection, tenant: str, appointment_id: str):
    return ipd.row(conn, 'SELECT "branchId", "patientId", "doctorId", "departmentId",'
                         ' "appointmentDate", "startTime", "visitType" FROM appointments'
                         ' WHERE id = :id AND "tenantId" = :t', id=appointment_id, t=tenant)


# -- prescription write -------------------------------------------------------------------

def valid_medicine_ids(conn: Connection, tenant: str, offered: list) -> set:
    return {str(r) for r in conn.execute(text(
        'SELECT id FROM pharmacy_medicines WHERE "tenantId" = :t AND "isActive" AND'
        ' "deletedAt" IS NULL AND id = ANY(CAST(:ids AS uuid[]))'),
        {"t": tenant, "ids": offered}).scalars()}


def medicine_catalogue(conn: Connection, tenant: str):
    return db.rows(conn, 'SELECT id, name, "genericName", strength FROM pharmacy_medicines'
                         ' WHERE "tenantId" = :t AND "isActive" AND "deletedAt" IS NULL',
                   {"t": tenant})


def find_prescription(conn: Connection, tenant: str, appointment_id):
    return db.one(conn, 'SELECT * FROM appointment_prescriptions WHERE "tenantId" = :t'
                        ' AND "appointmentId" = :a AND "deletedAt" IS NULL',
                  {"t": tenant, "a": appointment_id})


def insert_prescription(conn: Connection, values: dict) -> str:
    casts = {k: "CAST(:{} AS jsonb)".format(k) for k in JSON_COLUMNS}
    names = ", ".join(f'"{k}"' for k in values)
    marks = ", ".join(casts.get(k, f":{k}") for k in values)
    return str(conn.execute(text(
        f"INSERT INTO appointment_prescriptions ({names}) VALUES ({marks}) RETURNING id"),
        values).scalar_one())


def update_prescription(conn: Connection, prescription_id, changed: dict) -> None:
    casts = {k: "CAST(:{} AS jsonb)".format(k) for k in JSON_COLUMNS}
    sets = ", ".join(f'"{k}" = {casts.get(k, f":{k}")}' for k in changed)
    conn.execute(text(f'UPDATE appointment_prescriptions SET {sets}, "updatedAt" = now()'
                      ' WHERE id = :_id'), {**changed, "_id": prescription_id})


def delete_items(conn: Connection, prescription_id) -> None:
    conn.execute(text('DELETE FROM appointment_prescription_items WHERE'
                      ' "prescriptionId" = :p'), {"p": prescription_id})


def insert_item(conn: Connection, item: dict, prescription_id) -> None:
    names = ", ".join(f'"{k}"' for k in (*item, "prescriptionId"))
    marks = ", ".join(f":{k}" for k in (*item, "prescriptionId"))
    conn.execute(text(
        f"INSERT INTO appointment_prescription_items ({names}) VALUES ({marks})"),
        {**item, "prescriptionId": prescription_id})


def set_prescription_status(conn: Connection, tenant: str, appointment_id, status: str, at) -> None:
    conn.execute(text(
        'UPDATE appointments SET "prescriptionStatus" = :s, "prescribedAt" = :at,'
        ' "updatedAt" = now() WHERE id = :id AND "tenantId" = :t'),
        {"s": status, "at": at, "id": appointment_id, "t": tenant})


def mark_dispensed(conn: Connection, tenant: str, appointment_id) -> None:
    conn.execute(text(
        'UPDATE appointments SET "prescriptionStatus" = \'dispensed\','
        ' "updatedAt" = now() WHERE id = :id AND "tenantId" = :t AND'
        ' "prescriptionStatus" = \'prescribed\''),
        {"id": appointment_id, "t": tenant})

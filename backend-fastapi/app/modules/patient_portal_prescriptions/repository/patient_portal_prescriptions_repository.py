"""All SQL for the patient portal prescriptions, reorders, dashboard and PDF downloads.

Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.core.pharmacy_common import fetch_one, insert
from app.modules.patient_portal_prescriptions.entity.patient_portal_prescriptions_entity import SELECT, SIGNED
from app.modules.patient_portal_records.entity import patient_portal_records_entity as emr
from app.modules.prescription_fulfilment.repository import prescription_fulfilment_repository as fulfilment


# ----------------------------------------------------------------------------- prescriptions

def delivery_clinic_ids(conn: Connection, tenants: list) -> set:
    return {str(t) for t in conn.execute(text(
        'SELECT "tenantId" FROM pharmacy_pos_settings WHERE "tenantId" ='
        ' ANY(CAST(:t AS uuid[])) AND "allowRefillHomeDelivery" = true AND "deletedAt" IS NULL'),
        {"t": list(set(tenants))}).scalars()}


def refill_requests(conn: Connection, ids: list):
    return conn.execute(text(
        'SELECT * FROM prescription_reorder_requests WHERE "prescriptionId" ='
        ' ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL ORDER BY "requestedAt" DESC'
        ' LIMIT 200'), {"ids": ids}).mappings().all()


def refill_parcels(conn: Connection, request_ids: list):
    return conn.execute(text(
        'SELECT * FROM pharmacy_deliveries WHERE "reorderRequestId" ='
        ' ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL'
        ' ORDER BY "createdAt" DESC'), {"ids": request_ids}).mappings()


def signed_prescriptions(conn: Connection, patient_id: str, tenants: list):
    return conn.execute(text(
        SELECT + ' WHERE r."patientId" = :p AND r."tenantId" = ANY(CAST(:tenants AS uuid[]))'
                 f' AND r."deletedAt" IS NULL AND {SIGNED}'
                 ' ORDER BY COALESCE(r."prescribedAt", r."createdAt") DESC'),
        {"p": patient_id, "tenants": tenants}).mappings().all()


def prescription_items(conn: Connection, ids: list):
    return conn.execute(text(
        'SELECT "prescriptionId"::text AS prescription, medication, type, dosage, frequency,'
        ' route, duration, instructions, quantity, refills FROM'
        ' appointment_prescription_items WHERE "prescriptionId" ='
        ' ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL ORDER BY "sortOrder"'),
        {"ids": ids}).mappings()


def find_signed(conn: Connection, patient_id: str, prescription_id: str) -> dict | None:
    return fetch_one(
        conn, 'SELECT r.id::text AS id, r."tenantId"::text AS tenant, r."appointmentId"::text AS'
              ' appointment, r."patientId"::text AS patient FROM appointment_prescriptions r'
              ' JOIN appointments a ON a.id = r."appointmentId" AND a."deletedAt" IS NULL'
              f' WHERE r.id = :id AND r."patientId" = :p AND r."deletedAt" IS NULL AND {SIGNED}',
        id=prescription_id, p=patient_id)


def item_names(conn: Connection, prescription_id: str) -> list:
    return conn.execute(text(
        'SELECT medication, dosage FROM appointment_prescription_items WHERE'
        ' "prescriptionId" = :id AND "deletedAt" IS NULL ORDER BY "sortOrder"'),
        {"id": prescription_id}).all()


def patient_full_name(conn: Connection, patient_id: str):
    return conn.execute(text('SELECT "fullName" FROM patients WHERE id = :p'),
                        {"p": patient_id}).scalar()


def pending_reorder(conn: Connection, prescription_id: str) -> dict | None:
    return fetch_one(
        conn, 'SELECT * FROM prescription_reorder_requests WHERE "prescriptionId" = :id'
              " AND status = 'Pending' AND \"deletedAt\" IS NULL LIMIT 1", id=prescription_id)


def insert_reorder_request(conn: Connection, values: dict) -> None:
    insert(conn, "prescription_reorder_requests", values)


def update_reorder_request(conn: Connection, request_id, fields: dict) -> None:
    conn.execute(text(
        'UPDATE prescription_reorder_requests SET "fulfilmentMode" = :m,'
        ' "deliveryAddress" = :a, "deliveryPhone" = :ph, "updatedAt" = now()'
        " WHERE id = :id AND status = 'Pending'"),
        {"m": fields["fulfilmentMode"], "a": fields["deliveryAddress"],
         "ph": fields["deliveryPhone"], "id": request_id})


def insert_communication(conn: Connection, values: dict) -> None:
    insert(conn, "patient_communications", values)


# ----------------------------------------------------------------------------- dashboard

def patient_row(conn: Connection, patient_id: str) -> dict:
    return dict(conn.execute(text('SELECT * FROM patients WHERE id = :p AND "deletedAt" IS NULL'),
                             {"p": patient_id}).mappings().one())


def clinics_of(conn: Connection, patient_id: str) -> list[dict]:
    return [dict(c) for c in conn.execute(text(
        "SELECT t.id::text AS id, t.name, t.slug, COALESCE(g.\"defaultCurrency\", 'INR') AS currency"
        ' FROM tenants t LEFT JOIN payment_gateway_settings g ON g."tenantId" = t.id'
        ' JOIN patient_tenant_links l ON l."tenantId" = t.id AND l."patientId" = :p'
        ' AND l."deletedAt" IS NULL WHERE t."deletedAt" IS NULL ORDER BY t.name'),
        {"p": patient_id}).mappings()]


def links_of(conn: Connection, patient_id: str) -> list[dict]:
    return [dict(link) for link in conn.execute(text(
        'SELECT l.id::text AS id, l."createdAt", t.name FROM patient_tenant_links l'
        ' LEFT JOIN tenants t ON t.id = l."tenantId" AND t."deletedAt" IS NULL'
        ' WHERE l."patientId" = :p AND l."deletedAt" IS NULL ORDER BY l."createdAt"'),
        {"p": patient_id}).mappings()]


# ----------------------------------------------------------------------------- PDFs

def appointment_key(conn: Connection, patient_id: str, appointment_id: str):
    return conn.execute(text(
        'SELECT id::text, "tenantId"::text FROM appointments WHERE id = :id AND "patientId" = :p'
        ' AND "deletedAt" IS NULL'), {"id": appointment_id, "p": patient_id}).first()


def vital_row(conn: Connection, where: str, params: dict):
    return conn.execute(text(
        'SELECT v.id::text AS id, v.bp, v.pulse, v.temp, v.spo2, v.weight, v.height,'
        ' v."respiratoryRate", v."painScore", v.notes, v."createdAt",'
        ' a."appointmentDate"::text AS day, t.name AS clinic, pt."fullName", pt."patientNumber",'
        + emr.columns("u") + ' FROM appointment_vitals v'
        ' LEFT JOIN appointments a ON a.id = v."appointmentId" AND a."deletedAt" IS NULL'
        ' LEFT JOIN tenants t ON t.id = a."tenantId" AND t."deletedAt" IS NULL'
        ' LEFT JOIN patients pt ON pt.id = v."patientId" AND pt."deletedAt" IS NULL'
        + emr.DOCTOR.format("u", 'a."doctorId"') +
        f' WHERE v."patientId" = :p AND v."deletedAt" IS NULL AND {where} LIMIT 1'),
        params).mappings().first()


def emr_patient(conn: Connection, patient_id: str):
    return conn.execute(text(
        'SELECT id::text AS id, "fullName", "patientNumber", gender, "bloodGroup", allergies,'
        ' "medicalHistory", "currentMedications", "dateOfBirth" FROM patients WHERE id = :p'
        ' AND "deletedAt" IS NULL'), {"p": patient_id}).mappings().one()


def lab_order(conn: Connection, order_id: str, patient_id: str, tenants: list):
    return conn.execute(text(
        'SELECT o.id::text AS id, o.status, o."orderDate"::text AS day, o."sampleId", o."labObservations",'
        ' o."tenantId", pt."fullName", pt."patientNumber", t.name AS clinic,'
        + emr.columns("u") + ' FROM lab_orders o'
        ' LEFT JOIN patients pt ON pt.id = o."patientId" AND pt."deletedAt" IS NULL'
        ' LEFT JOIN tenants t ON t.id = o."tenantId" AND t."deletedAt" IS NULL'
        + emr.DOCTOR.format("u", 'o."doctorId"') +
        ' WHERE o.id = :id AND o."patientId" = :p AND o."tenantId" = ANY(CAST(:t AS uuid[]))'),
        {"id": order_id, "p": patient_id, "t": tenants}).mappings().first()


def lab_order_extra(conn: Connection, order_id: str):
    return conn.execute(text(
        'SELECT o."orderDate"::text AS day, o."sampleCollectedDate", o."collectedBy",'
        ' o."reportReadyAt", o."completedDate", o."verifiedBy", o."labObservations",'
        ' pt.phone, pt.gender, pt."dateOfBirth" FROM lab_orders o'
        ' LEFT JOIN patients pt ON pt.id = o."patientId" WHERE o.id = :id'),
        {"id": order_id}).mappings().first()


def verifier_name(conn: Connection, user_id):
    return conn.execute(text(
        'SELECT "firstName", "lastName" FROM user_profiles WHERE "userId" = :u'),
        {"u": user_id}).mappings().first()


def sample_types(conn: Connection, order_id: str) -> dict:
    return {r["testName"]: r["sampleType"] for r in conn.execute(text(
        'SELECT i."testName", t."sampleType" FROM lab_order_items i LEFT JOIN lab_tests t'
        ' ON t.id = i."testId" WHERE i."orderId" = :o'), {"o": order_id}).mappings()}


def order_items(conn: Connection, order_id: str) -> list:
    items = [dict(i) for i in conn.execute(text(
        'SELECT id::text AS id, "testName", status, "verifiedAt" FROM lab_order_items'
        ' WHERE "orderId" = :o ORDER BY id'), {"o": order_id}).mappings()]
    for item in items:
        item["results"] = conn.execute(text(
            'SELECT "paramName", value, unit, "refRange", flag FROM lab_result_entries'
            ' WHERE "orderItemId" = CAST(:i AS uuid)'), {"i": item["id"]}).mappings().all()
    return items


# ----------------------------------------------------------------------------- fulfilment views

def items_of_prescriptions(conn: Connection, ids: list) -> list:
    return fulfilment.rows(
        conn, 'SELECT * FROM appointment_prescription_items WHERE "prescriptionId" ='
              ' ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL', {"ids": ids})


def prescription_appointments(conn: Connection, tenant: str, ids: list) -> list:
    return fulfilment.rows(
        conn, 'SELECT p.id, p."appointmentId" FROM appointment_prescriptions p JOIN appointments a'
              ' ON a.id = p."appointmentId" AND a."deletedAt" IS NULL WHERE p."tenantId" = :t'
              ' AND p.id = ANY(CAST(:ids AS uuid[])) AND p."deletedAt" IS NULL',
        {"t": tenant, "ids": ids})


def pending_reorders(conn: Connection, tenant: str, ids: list):
    return conn.execute(text(
        'SELECT "prescriptionId"::text, "requestedAt" FROM prescription_reorder_requests'
        ' WHERE "tenantId" = :t AND "prescriptionId" = ANY(CAST(:ids AS uuid[]))'
        " AND status = 'Pending' AND \"deletedAt\" IS NULL ORDER BY \"requestedAt\""
        " DESC"), {"t": tenant, "ids": ids})

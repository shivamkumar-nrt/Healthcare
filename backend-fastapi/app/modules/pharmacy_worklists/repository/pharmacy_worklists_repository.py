"""All SQL for the pharmacy worklists. Receives an open connection."""

from app.core.pharmacy_common import fetch_all, fetch_one


def dispensed_transactions(conn, tenant: str, since: str) -> list:
    return fetch_all(
        conn, 'SELECT tx.*, m.name AS "medicineName" FROM pharmacy_stock_transactions tx'
              ' LEFT JOIN pharmacy_medicines m ON m.id = tx."medicineId" AND m."deletedAt" IS NULL'
              ' WHERE tx."tenantId" = :t AND tx."deletedAt" IS NULL'
              " AND tx.\"referenceType\"::text = 'Prescription' AND tx.type::text = 'Dispensed'"
              ' AND tx."transactionDate" >= CAST(:since AS timestamp)'
              ' ORDER BY tx."transactionDate" DESC, tx.id', t=tenant, since=since)


def prescriptions_by_appointment(conn, tenant: str, ids: list) -> list:
    return fetch_all(
        conn, 'SELECT p.id, p."appointmentId", a."branchId", a."patientId", pt."fullName"'
              ' FROM appointment_prescriptions p'
              ' LEFT JOIN appointments a ON a.id = p."appointmentId" AND a."deletedAt" IS NULL'
              ' LEFT JOIN patients pt ON pt.id = a."patientId" AND pt."deletedAt" IS NULL'
              ' WHERE p."tenantId" = :t AND p."deletedAt" IS NULL'
              ' AND p."appointmentId" = ANY(CAST(:ids AS uuid[]))', t=tenant, ids=ids)


def prescription_items(conn, prescription_ids: list) -> list:
    return fetch_all(
        conn, 'SELECT * FROM appointment_prescription_items WHERE "deletedAt" IS NULL'
              ' AND "prescriptionId" = ANY(CAST(:ids AS uuid[])) ORDER BY "createdAt", id',
        ids=prescription_ids)


def recent_prescription_notes(conn, tenant: str, patient_id) -> list:
    return fetch_all(
        conn, 'SELECT "additionalNotes" FROM appointment_prescriptions WHERE "tenantId" = :t'
              ' AND "patientId" = :p AND "deletedAt" IS NULL AND "additionalNotes" IS NOT NULL'
              ' ORDER BY "updatedAt" DESC LIMIT 5', t=tenant, p=patient_id)


def has_tenant_link(conn, tenant: str, patient_id: str):
    return fetch_one(conn, 'SELECT 1 AS x FROM patient_tenant_links WHERE "patientId" = :p'
                           ' AND "tenantId" = :t AND "deletedAt" IS NULL LIMIT 1',
                     p=patient_id, t=tenant)


def find_patient(conn, patient_id):
    return fetch_one(conn, 'SELECT * FROM patients WHERE id = :p AND "deletedAt" IS NULL',
                     p=patient_id)


def patient_sales(conn, tenant: str, patient_id: str) -> list:
    return fetch_all(
        conn, 'SELECT * FROM pharmacy_pos_sales WHERE "tenantId" = :t AND "patientId" = :p'
              " AND kind::text = 'Sale' AND \"deletedAt\" IS NULL"
              ' ORDER BY "invoiceDate" DESC, "createdAt" DESC, id LIMIT 200', t=tenant,
        p=patient_id)


def sale_items(conn, sale_ids: list) -> list:
    return fetch_all(
        conn, 'SELECT * FROM pharmacy_pos_sale_items WHERE "saleId" = ANY(CAST(:ids AS uuid[]))'
              ' AND "deletedAt" IS NULL ORDER BY "createdAt", id', ids=sale_ids)


def medicine_units(conn, tenant: str, medicine_ids: list) -> list:
    return fetch_all(
        conn, 'SELECT id, "salesUnitLabel", "purchaseUnitLabel", "unitsPerPurchaseUnit"'
              ' FROM pharmacy_medicines WHERE "tenantId" = :t AND "deletedAt" IS NULL'
              ' AND id = ANY(CAST(:ids AS uuid[]))', t=tenant, ids=medicine_ids)


def credit_notes(conn, tenant: str, patient_id: str) -> list:
    return fetch_all(
        conn, 'SELECT * FROM pharmacy_credit_notes WHERE "tenantId" = :t AND "patientId" = :p'
              ' AND "deletedAt" IS NULL ORDER BY "noteDate" DESC, id LIMIT 50', t=tenant,
        p=patient_id)


def sale_payments(conn, tenant: str, sale_ids: list) -> list:
    return fetch_all(
        conn, 'SELECT * FROM pharmacy_pos_sale_payments WHERE "tenantId" = :t AND "deletedAt" IS NULL'
              ' AND "saleId" = ANY(CAST(:ids AS uuid[])) ORDER BY "createdAt" DESC, id LIMIT 100',
        t=tenant, ids=sale_ids)


def refill_confirmations(conn, tenant: str, patient_id: str) -> list:
    return fetch_all(
        conn, 'SELECT * FROM pharmacy_refill_confirmations WHERE "tenantId" = :t AND'
              ' "patientId" = :p AND "deletedAt" IS NULL ORDER BY "createdAt" DESC, id LIMIT 25',
        t=tenant, p=patient_id)


def deliveries(conn, tenant: str, patient_id: str) -> list:
    return fetch_all(
        conn, 'SELECT * FROM pharmacy_deliveries WHERE "tenantId" = :t AND "patientId" = :p'
              ' AND "deletedAt" IS NULL ORDER BY "createdAt" DESC, id LIMIT 25', t=tenant,
        p=patient_id)


def wallet_total(conn, tenant: str, patient_id: str):
    return fetch_one(
        conn, 'SELECT COALESCE(SUM(amount), 0) AS total FROM patient_wallet_entries WHERE'
              ' "tenantId" = :t AND "patientId" = :p AND "deletedAt" IS NULL',
        t=tenant, p=patient_id)["total"]


def prescribed_consultations(conn, tenant: str, patient_id: str) -> list:
    return fetch_all(
        conn, 'SELECT p.id, p."appointmentId", a."appointmentDate", d.email AS "doctorEmail",'
              ' dp."firstName", dp."lastName" FROM appointment_prescriptions p'
              ' JOIN appointments a ON a.id = p."appointmentId" AND a."deletedAt" IS NULL'
              ' LEFT JOIN users d ON d.id = a."doctorId" AND d."deletedAt" IS NULL'
              ' LEFT JOIN user_profiles dp ON dp."userId" = d.id AND dp."deletedAt" IS NULL'
              ' WHERE p."tenantId" = :t AND p."patientId" = :p AND p."deletedAt" IS NULL'
              " AND a.\"prescriptionStatus\" IN ('prescribed', 'dispensed')"
              ' AND EXISTS (SELECT 1 FROM appointment_prescription_items i WHERE'
              ' i."prescriptionId" = p.id AND i."deletedAt" IS NULL)'
              ' ORDER BY a."appointmentDate" DESC, p."createdAt" DESC, p.id LIMIT 20',
        t=tenant, p=patient_id)


def find_patient_by_id(conn, patient_id):
    return fetch_one(conn, 'SELECT * FROM patients WHERE id = :i AND'
                           ' "deletedAt" IS NULL', i=patient_id)

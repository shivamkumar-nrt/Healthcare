"""All SQL for billing a counter sale against a prescription."""

from sqlalchemy import text

from app.core.pharmacy_common import fetch_all, fetch_one
from app.modules.pharmacy_pos_rx.entity.pharmacy_pos_rx_entity import CONTEXT_SQL


def context_by_consultation(conn, source_tenant: str, consultation_id) -> dict | None:
    return fetch_one(conn, CONTEXT_SQL + ' AND p."appointmentId" = :c LIMIT 1',
                     t=source_tenant, c=consultation_id)


def context_by_prescription(conn, source_tenant: str, prescription_id) -> dict | None:
    return fetch_one(conn, CONTEXT_SQL + " AND p.id = :c LIMIT 1", t=source_tenant,
                     c=prescription_id)


def patient_prescriptions(conn, source: dict, patient_id, today: str, start: str) -> list:
    where = ['p."tenantId" = :rx', 'p."patientId" = :patient', 'p."deletedAt" IS NULL',
             'a."prescriptionStatus" = \'prescribed\'',
             'a."appointmentDate" BETWEEN CAST(:start AS date) AND CAST(:today AS date)']
    params = {"rx": source["tenantId"], "patient": patient_id, "today": today,
              "start": start}
    if source["hostBranchIds"] is not None:
        where.append('a."branchId" = ANY(CAST(:hosts AS uuid[]))' if source["hostBranchIds"]
                     else "1 = 0")
        if source["hostBranchIds"]:
            params["hosts"] = source["hostBranchIds"]
    elif source["closedBranchIds"]:
        where.append('a."branchId" <> ALL(CAST(:closed AS uuid[]))')
        params["closed"] = source["closedBranchIds"]
    return fetch_all(
        conn, 'SELECT p.*, a."patientId" AS "visitPatientId", a."branchId" AS "visitBranchId"'
              ' FROM appointment_prescriptions p JOIN appointments a ON a.id = p."appointmentId"'
              f' AND a."deletedAt" IS NULL WHERE {" AND ".join(where)} ORDER BY'
              ' a."appointmentDate" DESC, a."startTime" ASC, p."createdAt" DESC', **params)


def approvals_for(conn, tenant: str, medicine_id) -> list:
    return fetch_all(
        conn, 'SELECT * FROM pharmacy_substitutions WHERE "tenantId" = :t AND "deletedAt" IS NULL'
              ' AND ("prescribedMedicineId" = :p OR "substituteMedicineId" = :p)',
        t=tenant, p=medicine_id)


def medicines_by_ids(conn, tenant: str, ids: list) -> list:
    return fetch_all(
        conn, 'SELECT id, name, strength FROM pharmacy_medicines WHERE "tenantId" = :t AND id ='
              ' ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL', t=tenant, ids=ids)


def doctor_profile(conn, doctor_id) -> dict | None:
    return fetch_one(conn, 'SELECT "firstName", "lastName", "licenseNo" FROM user_profiles'
                           ' WHERE "userId" = :u AND "deletedAt" IS NULL', u=doctor_id)


def set_item_substitution(conn, sale_id, medicine_id: str, swap: dict) -> None:
    conn.execute(text(
        'UPDATE pharmacy_pos_sale_items SET "substitutedForMedicineId" = :o,'
        ' "substitutedForName" = :n, "substitutionId" = :s, "updatedAt" = now()'
        ' WHERE "saleId" = :sale AND "medicineId" = :m'),
        {"o": swap["substitutedForMedicineId"], "n": swap["substitutedForName"],
         "s": swap["substitutionId"], "sale": str(sale_id), "m": medicine_id})


def pending_delivery_request(conn, source_tenant: str, consultation_id: str) -> dict | None:
    return fetch_one(
        conn, 'SELECT * FROM prescription_reorder_requests WHERE "tenantId" = :t AND'
              ' "appointmentId" = :c AND status = \'Pending\' AND'
              ' "fulfilmentMode" = \'delivery\' AND "deletedAt" IS NULL'
              ' ORDER BY "requestedAt" DESC LIMIT 1', t=source_tenant, c=consultation_id)


def patient_contact(conn, patient_id) -> dict | None:
    return fetch_one(conn, 'SELECT "fullName", phone FROM patients WHERE id = :p'
                           ' AND "deletedAt" IS NULL', p=patient_id)


def live_delivery(conn, tenant: str, sale_id) -> dict | None:
    return fetch_one(conn, 'SELECT 1 FROM pharmacy_deliveries WHERE "tenantId" = :t AND'
                           ' "saleId" = :s AND status IN (\'Pending\', \'Dispatched\')'
                           ' AND "deletedAt" IS NULL', t=tenant, s=sale_id)

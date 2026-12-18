"""All SQL for prescription fulfilment. Receives an open connection; owns no transactions."""

from sqlalchemy import text


def rows(conn, sql: str, params: dict) -> list:
    found = conn.execute(text(sql), params).mappings().all()
    return [{k: str(v) if k == "id" or k.endswith("Id") and v is not None else v
             for k, v in row.items()} for row in found]


def raw(conn, sql: str, params: dict) -> list:
    return conn.execute(text(sql), params).mappings().all()


def dispensed_stock(conn, params: dict) -> list:
    return raw(conn, 'SELECT "medicineId", SUM(quantity) AS qty FROM'
                     ' pharmacy_stock_transactions WHERE "tenantId" = :t AND'
                     ' "referenceType" = \'Prescription\' AND type = \'Dispensed\' AND'
                     ' "referenceId" = :c AND "deletedAt" IS NULL GROUP BY "medicineId"',
               params)


def substituted_sales(conn, params: dict) -> list:
    return raw(conn, 'SELECT i."medicineId", i."substitutedForMedicineId" AS original,'
                     ' SUM(i.qty) AS qty FROM pharmacy_pos_sale_items i JOIN'
                     ' pharmacy_pos_sales s ON s.id = i."saleId" AND s."deletedAt" IS NULL'
                     ' WHERE s."tenantId" = :t AND s."consultationId" = :c AND'
                     " s.kind = 'Sale' AND i.\"substitutedForMedicineId\" IS NOT NULL AND"
                     ' i."deletedAt" IS NULL GROUP BY i."medicineId",'
                     ' i."substitutedForMedicineId"', params)


def returned_units(conn, tenant: str, consultation: str) -> list:
    return raw(
        conn,
        'SELECT COALESCE(si."substitutedForMedicineId", ni."medicineId") AS medicine,'
        ' SUM(ni.qty) AS qty FROM pharmacy_credit_note_items ni JOIN pharmacy_credit_notes n'
        ' ON n.id = ni."creditNoteId" AND n."deletedAt" IS NULL JOIN pharmacy_pos_sales s'
        ' ON s.id = n."saleId" AND s."deletedAt" IS NULL LEFT JOIN pharmacy_pos_sale_items si'
        ' ON si.id = ni."saleItemId" AND si."deletedAt" IS NULL WHERE n."tenantId" = :t AND'
        ' s."consultationId" = :c AND ni."deletedAt" IS NULL GROUP BY 1',
        {"t": tenant, "c": consultation})


def returned_by_item(conn, tenant: str, item_ids: list) -> list:
    return raw(
        conn, 'SELECT "saleItemId", SUM(qty) AS qty FROM pharmacy_credit_note_items WHERE'
              ' "tenantId" = :t AND "saleItemId" = ANY(CAST(:ids AS uuid[])) AND'
              ' "deletedAt" IS NULL GROUP BY "saleItemId"', {"t": tenant, "ids": item_ids})


def stored_estimates(conn, tenant: str, item_ids: list) -> list:
    return raw(
        conn, 'SELECT * FROM pharmacy_rx_qty_estimates WHERE "tenantId" = :t AND'
              ' "prescriptionItemId" = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL',
        {"t": tenant, "ids": item_ids})


def store_estimates(conn, rows_: list) -> None:
    conn.execute(text(
        'INSERT INTO pharmacy_rx_qty_estimates ("tenantId", "prescriptionItemId",'
        ' "medicineId", "inputHash", qty, source, basis) VALUES (:t, :item, :medicine,'
        ' :hash, :qty, :source, :basis) ON CONFLICT ("tenantId", "prescriptionItemId")'
        ' DO UPDATE SET "medicineId" = EXCLUDED."medicineId", "inputHash" ='
        ' EXCLUDED."inputHash", qty = EXCLUDED.qty, source = EXCLUDED.source,'
        ' basis = EXCLUDED.basis, "updatedAt" = EXCLUDED."updatedAt"'), rows_)


def sales_of_consultation(conn, tenant: str, consultation: str) -> list:
    return rows(conn, 'SELECT id, code, "invoiceNumber", "invoiceDate", "createdAt" FROM'
                      ' pharmacy_pos_sales WHERE "tenantId" = :t AND "consultationId" = :c AND'
                      ' kind = \'Sale\' AND "deletedAt" IS NULL ORDER BY "createdAt"',
                {"t": tenant, "c": consultation})


def sale_items(conn, sale_ids: list) -> list:
    return raw(conn, 'SELECT * FROM pharmacy_pos_sale_items WHERE "saleId" ='
                     ' ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL',
               {"ids": sale_ids})


def find_prescription(conn, params: dict) -> list:
    return rows(conn, 'SELECT p.id, p."patientId", a."patientId" AS "visitPatientId"'
                      ' FROM appointment_prescriptions p JOIN appointments a ON'
                      ' a.id = p."appointmentId" AND a."deletedAt" IS NULL WHERE'
                      ' p."tenantId" = :t AND p."appointmentId" = :c AND'
                      ' p."deletedAt" IS NULL LIMIT 1', params)


def prescription_items(conn, prescription_id) -> list:
    return rows(conn, 'SELECT * FROM appointment_prescription_items WHERE'
                      ' "prescriptionId" = :p AND "deletedAt" IS NULL',
                {"p": prescription_id})


def open_reorder(conn, tenant: str, prescription_id):
    return conn.execute(text(
        'SELECT "requestedAt" FROM prescription_reorder_requests WHERE "tenantId" = :t AND'
        ' "prescriptionId" = :p AND status = \'Pending\' AND "deletedAt" IS NULL'
        ' ORDER BY "requestedAt" DESC LIMIT 1'),
        {"t": tenant, "p": prescription_id}).first()


def active_medicines(conn, tenant: str) -> list:
    return rows(conn, 'SELECT id, code, name, "genericName", strength,'
                      ' "salesUnitLabel", "purchaseUnitLabel",'
                      ' "unitsPerPurchaseUnit", "packSize" FROM pharmacy_medicines'
                      ' WHERE "tenantId" = :t AND "isActive" AND "deletedAt" IS NULL',
                {"t": tenant})


def patient_linked(conn, tenant: str, patient: str):
    return conn.execute(text(
        'SELECT 1 FROM patient_tenant_links WHERE "tenantId" = :t AND "patientId" = :p'
        ' AND "deletedAt" IS NULL'), {"t": tenant, "p": patient}).first()


def dispensed_items(conn, tenant: str, patient: str, limit) -> list:
    return rows(conn,
                'SELECT i.id, s.id AS "saleId", s.code AS "saleCode",'
                ' COALESCE(CAST(s."invoiceDate" AS text), CAST(s."createdAt" AS text)) AS date,'
                ' i."medicineName", i.strength, i.qty, i."substitutedForName",'
                ' s."consultationId", s."prescriptionId", s."doctorName"'
                ' FROM pharmacy_pos_sale_items i JOIN pharmacy_pos_sales s'
                ' ON s.id = i."saleId" AND s."deletedAt" IS NULL'
                ' WHERE s."tenantId" = :t AND s."patientId" = :p AND s.kind = \'Sale\''
                ' AND i."deletedAt" IS NULL ORDER BY s."createdAt" DESC, i."medicineName"'
                ' LIMIT :limit', {"t": tenant, "p": patient, "limit": limit})

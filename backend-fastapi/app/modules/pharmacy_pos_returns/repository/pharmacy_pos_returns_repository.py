"""All SQL for credit notes and bill cancellation. Receives an open connection."""

from app.core.pharmacy_common import fetch_all, fetch_one


def find_note(conn, note_id):
    return fetch_one(conn, 'SELECT * FROM pharmacy_credit_notes WHERE id = :i', i=note_id)


def note_items(conn, note_id) -> list:
    return fetch_all(conn, 'SELECT * FROM pharmacy_credit_note_items WHERE "creditNoteId" = :n'
                           ' AND "deletedAt" IS NULL', n=note_id)


def returned_quantities(conn, tenant: str, sale_id) -> list:
    return fetch_all(
        conn, 'SELECT i."saleItemId", SUM(i.qty) AS qty FROM pharmacy_credit_note_items i JOIN'
              ' pharmacy_credit_notes n ON n.id = i."creditNoteId" AND n."deletedAt" IS NULL'
              ' WHERE n."tenantId" = :t AND n."saleId" = :s AND i."saleItemId" IS NOT NULL'
              ' AND i."deletedAt" IS NULL GROUP BY i."saleItemId"', t=tenant, s=sale_id)


def find_batch_by_number(conn, tenant: str, medicine_id, batch_no: str):
    return fetch_one(
        conn, 'SELECT * FROM pharmacy_medicine_batches WHERE "tenantId" = :t AND'
              ' "medicineId" = :m AND "batchNo" = :b AND "deletedAt" IS NULL',
        t=tenant, m=medicine_id, b=batch_no)


def note_number_exists(conn, tenant: str, number: str):
    return fetch_one(conn, 'SELECT 1 FROM pharmacy_credit_notes WHERE "tenantId" = :t'
                           ' AND "noteNumber" = :n', t=tenant, n=number)


def loyalty_balance(conn, tenant: str, patient_id):
    return fetch_one(
        conn, 'SELECT COALESCE(SUM(points), 0) AS total FROM pharmacy_loyalty_entries WHERE'
              ' "tenantId" = :t AND "patientId" = :p AND "deletedAt" IS NULL',
        t=tenant, p=patient_id)


def sale_items(conn, sale_id) -> list:
    return fetch_all(conn, 'SELECT * FROM pharmacy_pos_sale_items WHERE "saleId" = :s'
                           ' AND "deletedAt" IS NULL', s=sale_id)


def notes_for_sale(conn, tenant: str, sale_id) -> list:
    return fetch_all(conn, 'SELECT id, "totalAmount" FROM pharmacy_credit_notes WHERE'
                           ' "tenantId" = :t AND "saleId" = :s AND "deletedAt" IS NULL',
                     t=tenant, s=sale_id)


def refund_methods(conn, tenant: str, note_id) -> list:
    return fetch_all(conn, 'SELECT method FROM pharmacy_credit_note_refunds WHERE'
                           ' "tenantId" = :t AND "creditNoteId" = :n AND "deletedAt" IS NULL'
                           ' ORDER BY "createdAt"', t=tenant, n=note_id)


def find_medicine(conn, medicine_id):
    return fetch_one(conn, 'SELECT * FROM pharmacy_medicines WHERE id = :i AND'
                           ' "deletedAt" IS NULL', i=medicine_id)


def find_batch(conn, batch_id):
    return fetch_one(conn, 'SELECT * FROM pharmacy_medicine_batches WHERE id = :i AND'
                           ' "deletedAt" IS NULL', i=batch_id)

"""All SQL for e-way bills. Receives an open connection; owns no transactions."""

from app.core.pharmacy_common import fetch_all, fetch_one, find, insert, update
from app.modules.pharmacy_eway_bills.entity.pharmacy_eway_bills_entity import TABLE


def gst_profile(conn, tenant: str):
    return (fetch_one(conn, 'SELECT * FROM pharmacy_gst_profiles WHERE "tenantId" = :t AND'
                            ' "branchId" IS NULL AND "isActive" AND "deletedAt" IS NULL'
                            ' LIMIT 1', t=tenant)
            or fetch_one(conn, 'SELECT * FROM pharmacy_gst_profiles WHERE "tenantId" = :t AND'
                               ' "isActive" AND "deletedAt" IS NULL ORDER BY "createdAt"'
                               ' LIMIT 1', t=tenant) or {})


def find_purchase_return(conn, tenant: str, document_id: str):
    return find(conn, "pharmacy_purchase_returns", tenant, document_id)


def find_supplier(conn, supplier_id):
    return fetch_one(conn, 'SELECT * FROM pharmacy_suppliers WHERE id = :i AND '
                           '"deletedAt" IS NULL', i=supplier_id)


def return_items(conn, return_id):
    return fetch_all(conn, 'SELECT * FROM pharmacy_purchase_return_items WHERE '
                           '"purchaseReturnId" = :n AND "deletedAt" IS NULL '
                           'ORDER BY "createdAt", id', n=return_id)


def find_transfer(conn, tenant: str, document_id: str):
    return find(conn, "pharmacy_stock_transfers", tenant, document_id)


def find_medicine(conn, medicine_id):
    return fetch_one(conn, 'SELECT * FROM pharmacy_medicines WHERE id = :i AND '
                           '"deletedAt" IS NULL', i=medicine_id)


def find_batch(conn, batch_id):
    return fetch_one(conn, 'SELECT * FROM pharmacy_medicine_batches WHERE id = :i AND '
                           '"deletedAt" IS NULL', i=batch_id)


def find_location(conn, location_id):
    return fetch_one(conn, 'SELECT * FROM pharmacy_locations WHERE id = :i AND '
                           '"deletedAt" IS NULL', i=location_id)


def find_branch(conn, branch_id):
    return fetch_one(conn, 'SELECT * FROM branches WHERE id = :i AND '
                           '"deletedAt" IS NULL', i=branch_id)


def return_candidates(conn, tenant: str, start: str, to: str):
    return fetch_all(
        conn, 'SELECT r.*, s.name AS "supplierName" FROM pharmacy_purchase_returns r LEFT JOIN'
              ' pharmacy_suppliers s ON s.id = r."supplierId" AND s."deletedAt" IS NULL'
              ' WHERE r."tenantId" = :t AND r."deletedAt" IS NULL AND r.status <> \'Cancelled\''
              ' AND r."noteDate" BETWEEN :a AND :b', t=tenant, a=start, b=to)


def transfer_candidates(conn, tenant: str, start: str, to: str):
    return fetch_all(
        conn, 'SELECT x.*, b."purchasePrice", p.name AS "pharmacyName" FROM'
              ' pharmacy_stock_transfers x LEFT JOIN pharmacy_medicine_batches b ON b.id ='
              ' x."batchId" AND b."deletedAt" IS NULL LEFT JOIN pharmacy_locations p ON'
              ' p.id = x."destinationPharmacyId" AND p."deletedAt" IS NULL WHERE'
              ' x."tenantId" = :t AND x."deletedAt" IS NULL AND x.status <> \'Cancelled\' AND'
              ' x."createdAt" BETWEEN CAST(:a AS timestamp) AND CAST(:b AS timestamp)',
        t=tenant, a=f"{start[:10]} 00:00:00", b=f"{to[:10]} 23:59:59")


def bills_for_documents(conn, tenant: str, ids: list):
    return fetch_all(conn, f'SELECT * FROM {TABLE} WHERE "tenantId" = :t AND "deletedAt" IS NULL'
                           ' AND "documentId" = ANY(CAST(:ids AS uuid[]))', t=tenant, ids=ids)


def find_for_document(conn, tenant: str, kind: str, document_id: str):
    return fetch_one(conn, f'SELECT * FROM {TABLE} WHERE "tenantId" = :t AND "documentType"'
                           ' = :k AND "documentId" = :d AND "deletedAt" IS NULL',
                     t=tenant, k=kind, d=document_id)


def find_bill(conn, tenant: str, row_id: str):
    return find(conn, TABLE, tenant, row_id)


def number_clash(conn, tenant: str, number: str, row_id: str):
    return fetch_one(conn, f'SELECT "documentNo" FROM {TABLE} WHERE "tenantId" = :t AND'
                           ' "ewayBillNo" = :n AND id <> :i AND "deletedAt" IS NULL',
                     t=tenant, n=number, i=row_id)


def insert_bill(conn, values: dict):
    return insert(conn, TABLE, values)


def update_bill(conn, existing, values: dict):
    return update(conn, TABLE, existing, values)


def register_rows(conn, tenant: str, query: dict):
    where = ""
    params = {"t": tenant}
    if query.get("dateFrom") and query.get("dateTo"):
        where = ' AND "documentDate" BETWEEN :a AND :b'
        params |= {"a": query["dateFrom"][:10], "b": query["dateTo"][:10]}
    return fetch_all(conn, f'SELECT * FROM {TABLE} WHERE "tenantId" = :t AND "deletedAt" IS NULL'
                           f'{where} ORDER BY "documentDate" DESC, "createdAt" DESC LIMIT 500',
                     **params)

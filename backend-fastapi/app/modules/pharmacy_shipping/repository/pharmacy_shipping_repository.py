"""All SQL for pharmacy shipping. Receives an open connection; owns no transactions."""

from app.core.pharmacy_common import fetch_all, fetch_one, find, insert, soft_delete, update
from app.modules.pharmacy_shipping.entity.pharmacy_shipping_entity import COURIERS, DELIVERIES


def list_couriers(conn, tenant, include_inactive, term: str) -> list:
    sql = 'SELECT * FROM pharmacy_couriers WHERE "tenantId" = :t AND "deletedAt" IS NULL'
    params = {"t": tenant}
    if not include_inactive:
        sql += " AND active = true"
    if term:
        sql += " AND (name ILIKE :term OR code ILIKE :term)"
        params["term"] = f"%{term}%"
    return fetch_all(conn, sql + " ORDER BY active DESC, name ASC LIMIT 200", **params)


def code_taken(conn, tenant, code, except_id=None):
    return fetch_one(conn, 'SELECT id FROM pharmacy_couriers WHERE "tenantId" = :t AND'
                           ' upper(code) = :c AND "deletedAt" IS NULL'
                           ' AND id IS DISTINCT FROM CAST(:x AS uuid)',
                     t=tenant, c=code.upper(), x=except_id)


def find_courier(conn, tenant, row_id, **options):
    return find(conn, COURIERS, tenant, row_id, **options)


def insert_courier(conn, values: dict):
    return insert(conn, COURIERS, values)


def update_courier(conn, row, values: dict) -> None:
    update(conn, COURIERS, row, values)


def count_parcels_in_transit(conn, tenant, courier_id) -> int:
    return len(fetch_all(
        conn, 'SELECT id FROM pharmacy_deliveries WHERE "tenantId" = :t AND "courierId" = :c'
              " AND \"shipmentStatus\" IN ('booked', 'in_transit', 'out_for_delivery')"
              ' AND "deletedAt" IS NULL', t=tenant, c=courier_id))


def delete_courier(conn, tenant, courier_id) -> None:
    soft_delete(conn, COURIERS, tenant, courier_id)


def list_shipments(conn, tenant, query, day: str) -> list:
    sql = ('SELECT d.* FROM pharmacy_deliveries d WHERE d."tenantId" = :t AND d.mode = \'courier\''
           ' AND d."deletedAt" IS NULL')
    params = {"t": tenant}
    active = " AND d.\"shipmentStatus\" IN ('booked', 'in_transit', 'out_for_delivery')"
    for key, clause in (("branchId", 'd."branchId" = :branchId'),
                        ("shipmentStatus", 'd."shipmentStatus" = :shipmentStatus'),
                        ("courierId", 'd."courierId" = :courierId')):
        if query.get(key):
            sql += f" AND {clause}"
            params[key] = query[key]
    if query.get("active"):
        sql += active
    if query.get("overdue"):
        sql += ' AND d."expectedBy" < :today' + active
        params["today"] = day
    if query.get("from"):
        sql += ' AND d."shippedAt" >= CAST(:from AS date)'
        params["from"] = query["from"][:10]
    if query.get("to"):
        sql += ' AND d."shippedAt" < (CAST(:to AS date) + INTERVAL \'1 day\')'
        params["to"] = query["to"][:10]
    term = (query.get("search") or "").strip()
    if term:
        sql += (' AND (d.code ILIKE :term OR d."recipientName" ILIKE :term OR d."recipientPhone"'
                ' ILIKE :term OR d."awbNumber" ILIKE :term OR d.pincode ILIKE :term)')
        params["term"] = f"%{term}%"
    return fetch_all(conn, sql + ' ORDER BY d."shippedAt" DESC NULLS LAST,'
                                 ' d."createdAt" DESC LIMIT 501', **params)


def couriers_by_id(conn, tenant) -> dict:
    return {r["id"]: r for r in fetch_all(
        conn, 'SELECT * FROM pharmacy_couriers WHERE "tenantId" = :t AND "deletedAt" IS NULL',
        t=tenant)}


def find_delivery(conn, tenant, row_id, **options):
    return find(conn, DELIVERIES, tenant, row_id, **options)


def update_delivery(conn, row, values: dict) -> None:
    update(conn, DELIVERIES, row, values)


def awb_taken(conn, tenant, courier_id, awb, exclude_id):
    return fetch_one(conn, 'SELECT id FROM pharmacy_deliveries WHERE "tenantId" = :t AND'
                           ' "courierId" = :c AND "awbNumber" = :a AND id != :id'
                           ' AND "deletedAt" IS NULL',
                     t=tenant, c=courier_id, a=awb, id=exclude_id)


def sale_lines(conn, sale_id) -> list:
    return fetch_all(
        conn, 'SELECT coalesce(i."medicineName", m.name, \'an item\') AS name, m.id AS mid,'
              ' m."isRefrigerated" AS cold, m.schedule FROM pharmacy_pos_sale_items i'
              ' LEFT JOIN pharmacy_medicines m ON m.id = i."medicineId" WHERE i."saleId" = :s',
        s=sale_id)


def notice_patient(conn, tenant, patient_id):
    return fetch_one(
        conn, 'SELECT p.* FROM patients p JOIN patient_tenant_links l ON l."patientId" ='
              ' p.id AND l."deletedAt" IS NULL WHERE p.id = :id AND l."tenantId" = :t'
              ' AND p."deletedAt" IS NULL LIMIT 1', id=patient_id, t=tenant)


def custom_template(conn, tenant, language):
    return fetch_one(
        conn, 'SELECT subject, body FROM communication_templates WHERE "tenantId" = :t AND'
              " \"eventId\" = 'pharmacy_shipment_update' AND channel = 'whatsapp' AND"
              ' language = :l AND "isActive" AND "deletedAt" IS NULL LIMIT 1',
        t=tenant, l=language)


def gst_profile(conn, tenant, branch):
    return fetch_one(
        conn, 'SELECT * FROM pharmacy_gst_profiles WHERE "tenantId" = :t AND "branchId"'
              ' IS NOT DISTINCT FROM CAST(:b AS uuid) AND "isActive" AND "deletedAt" IS NULL'
              ' LIMIT 1', t=tenant, b=branch)

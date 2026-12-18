"""All SQL for the storefront: settings, catalogue, online orders, pricing and stock holds.
Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.core.pharmacy_common import fetch_all, fetch_one, insert
from app.common.pipes.pagination import paginate
from app.modules.pharmacy_storefront.entity.pharmacy_storefront_entity import (
    ORDER_SOURCE, ORDERS, PATIENT_CATALOGUE, SETTINGS_TABLE, STAFF_CATALOGUE)


# --- settings -------------------------------------------------------------------

def settings(conn: Connection, tenant_id: str) -> dict | None:
    return fetch_one(conn, 'SELECT * FROM pharmacy_storefront_settings WHERE "tenantId" = :t'
                           ' AND "deletedAt" IS NULL LIMIT 1', t=tenant_id)


def find_pharmacy_counter(conn: Connection, pharmacy_id, tenant: str):
    return fetch_one(
        conn, 'SELECT "branchId", "isActive" FROM pharmacy_locations WHERE id = :id AND'
              ' "tenantId" = :t AND "deletedAt" IS NULL', id=pharmacy_id, t=tenant)


def branch_exists(conn: Connection, branch_id, tenant: str):
    return fetch_one(conn, 'SELECT id FROM branches WHERE id = :id AND "tenantId" = :t'
                           ' AND "deletedAt" IS NULL', id=branch_id, t=tenant)


def update_settings(conn: Connection, existing_id, values: dict, serialised_pincodes: str) -> dict:
    return dict(conn.execute(text(
        "UPDATE pharmacy_storefront_settings SET "
        + ", ".join(f'"{k}" = ' + (f"CAST(:{k} AS jsonb)" if k == "serviceablePincodes"
                                    else f":{k}") for k in values)
        + " WHERE id = :id RETURNING *"),
        {**values, "serviceablePincodes": serialised_pincodes, "id": existing_id},
    ).mappings().one())


def insert_settings(conn: Connection, values: dict):
    return insert(conn, SETTINGS_TABLE, values)


# --- catalogue ------------------------------------------------------------------

def paginate_staff_catalogue(conn: Connection, query: dict, tenant_id: str):
    return paginate(
        conn, query, STAFF_CATALOGUE, select="m.*", source="pharmacy_medicines m",
        where=['m."tenantId" = :t', 'm."deletedAt" IS NULL', 'm."isActive"'],
        params={"t": tenant_id})


def paginate_patient_catalogue(conn: Connection, query: dict, tenant: str):
    return paginate(
        conn, query, PATIENT_CATALOGUE, select="m.*", source="pharmacy_medicines m",
        where=['m."tenantId" = :t', 'm."deletedAt" IS NULL', 'm."isActive"',
               'm."onlineListed"',
               "UPPER(REGEXP_REPLACE(TRIM(COALESCE(m.schedule, '')), '^SCHEDULE\\s+', '',"
               " 'i')) = 'OTC'",
               'm."prescriptionRequired" = false', 'm."isNarcotic" = false'],
        params={"t": tenant})


def set_listed(conn: Connection, listed: bool, tenant: str, ids: list) -> None:
    conn.execute(text(
        'UPDATE pharmacy_medicines SET "onlineListed" = :listed, "updatedAt" = now()'
        ' WHERE "tenantId" = :t AND id = ANY(CAST(:ids AS uuid[]))'),
        {"listed": listed, "t": tenant, "ids": ids})


# --- orders ---------------------------------------------------------------------

def order_page(conn: Connection, query: dict, where: list, params: dict):
    rows, meta, links = paginate(
        conn, query, ORDERS, select="o.*", source=ORDER_SOURCE,
        where=[*where, 'o."deletedAt" IS NULL'], params=params)
    ids = [str(r["reservationId"]) for r in rows]
    reservations = {str(r["id"]): r for r in fetch_all(
        conn, 'SELECT * FROM pharmacy_stock_reservations WHERE id = ANY(CAST(:ids AS uuid[]))'
              ' AND "deletedAt" IS NULL', ids=ids)} if ids else {}
    return rows, reservations, meta, links


def order_summary_rows(conn: Connection, tenant_id: str) -> dict:
    return {r["status"]: r for r in fetch_all(
        conn, 'SELECT r.status, COUNT(*) AS count, COALESCE(SUM(o.subtotal), 0) AS value'
              ' FROM pharmacy_online_orders o JOIN pharmacy_stock_reservations r ON'
              ' r.id = o."reservationId" AND r."tenantId" = o."tenantId" WHERE'
              ' o."tenantId" = :t AND o."deletedAt" IS NULL GROUP BY r.status',
        t=tenant_id)}


def patient_clinics(conn: Connection, patient_id):
    return fetch_all(
        conn, 'SELECT t.id, t.slug FROM tenants t JOIN patient_tenant_links l ON'
              ' l."tenantId" = t.id AND l."patientId" = :p AND l."deletedAt" IS NULL WHERE'
              ' t."deletedAt" IS NULL AND t.status = \'active\' AND lower(t.slug) <> \'admin\''
              " ORDER BY t.name", p=patient_id)


def fulfilment_pharmacy(conn: Connection, wanted, tenant_id: str):
    return fetch_one(
        conn, 'SELECT id, name, "branchId", "isActive" FROM pharmacy_locations WHERE id = :id AND'
              ' "tenantId" = :t AND "deletedAt" IS NULL', id=wanted, t=tenant_id)


def mark_reservation_online(conn: Connection, reservation_id, tenant: str) -> None:
    conn.execute(text(
        'UPDATE pharmacy_stock_reservations SET source = \'online\', "updatedAt" = now()'
        ' WHERE id = :id AND "tenantId" = :t'), {"id": reservation_id, "t": tenant})


def insert_order(conn: Connection, values: dict):
    return insert(conn, "pharmacy_online_orders", values)


def lock_order(conn: Connection, order_id: str, tenant: str, patient_id):
    return fetch_one(
        conn, 'SELECT * FROM pharmacy_online_orders WHERE id = :id AND "tenantId" = :t AND'
              ' "patientId" = :p AND "deletedAt" IS NULL FOR UPDATE',
        id=order_id, t=tenant, p=patient_id)


def lock_reservation(conn: Connection, reservation_id, tenant: str):
    return fetch_one(
        conn, 'SELECT * FROM pharmacy_stock_reservations WHERE id = :id AND "tenantId" = :t'
              ' AND "deletedAt" IS NULL FOR UPDATE', id=reservation_id, t=tenant)


def cancel_order(conn: Connection, order_id, tenant: str) -> None:
    conn.execute(text(
        'UPDATE pharmacy_online_orders SET "cancelledAt" = LOCALTIMESTAMP, "updatedAt" = now()'
        ' WHERE id = :id AND "tenantId" = :t'), {"id": order_id, "t": tenant})


# --- GST and tax ----------------------------------------------------------------

_GST_BASE = 'SELECT * FROM pharmacy_gst_profiles WHERE "tenantId" = :t AND "isActive" AND' \
            ' "deletedAt" IS NULL'


def gst_profile_of_branch(conn: Connection, tenant_id: str, branch_id):
    return fetch_one(conn, _GST_BASE + ' AND "branchId" = :b LIMIT 1', t=tenant_id, b=branch_id)


def gst_profile_clinic_wide(conn: Connection, tenant_id: str):
    return fetch_one(conn, _GST_BASE + ' AND "branchId" IS NULL LIMIT 1', t=tenant_id)


def branch_state(conn: Connection, tenant_id: str, branch_id):
    return conn.execute(text(
        'SELECT lower(btrim(state)) FROM branches WHERE id = :b AND "tenantId" = :t'
        ' AND "deletedAt" IS NULL'), {"b": branch_id, "t": tenant_id}).scalar()


def gst_profile_of_state(conn: Connection, tenant_id: str, state: str):
    return fetch_one(
        conn, 'SELECT p.* FROM pharmacy_gst_profiles p LEFT JOIN branches b ON b.id ='
              ' p."branchId" AND b."deletedAt" IS NULL WHERE p."tenantId" = :t AND p."isActive"'
              ' AND p."deletedAt" IS NULL AND lower(btrim(COALESCE(b.state, p.state, \'\'))) = :s'
              ' ORDER BY p."createdAt" LIMIT 1', t=tenant_id, s=state)


def tax_rate(conn: Connection, tenant_id: str, code: str, today: str):
    return fetch_one(
        conn, 'SELECT "ratePercent", "cessPercent", "isExempt" FROM pharmacy_tax_rates WHERE'
              ' "tenantId" = :t AND "hsnCode" = :h AND "isActive" AND "deletedAt" IS NULL AND'
              ' "effectiveFrom" <= CAST(:d AS date) ORDER BY "effectiveFrom" DESC LIMIT 1',
        t=tenant_id, h=code, d=today)


def branch_pharmacy_mode(conn: Connection, tenant_id: str, branch_id):
    return fetch_one(
        conn, 'SELECT b."pharmacyMode" AS bm, b."pharmacyOperatorId" AS bo, t."pharmacyMode" AS tm,'
              ' t."pharmacyOperatorId" AS tope FROM branches b JOIN tenants t ON t.id = b."tenantId"'
              ' WHERE b.id = :b AND b."tenantId" = :t AND b."deletedAt" IS NULL',
        b=branch_id, t=tenant_id)


def tenant_name(conn: Connection, tenant_id):
    return conn.execute(text('SELECT name FROM tenants WHERE id = :o AND "deletedAt" IS NULL'),
                        {"o": tenant_id}).scalar()


# --- medicines and stock --------------------------------------------------------

def medicines(conn: Connection, tenant_id: str, ids: list):
    return fetch_all(conn, 'SELECT * FROM pharmacy_medicines WHERE "tenantId" = :t AND'
                           ' id = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL',
                     t=tenant_id, ids=list(ids))


def reserved_rows(conn: Connection, tenant_id: str, batch_ids: list):
    return fetch_all(
        conn, 'SELECT i."batchId", COALESCE(SUM(i.qty), 0) AS qty FROM'
              ' pharmacy_stock_reservation_items i JOIN pharmacy_stock_reservations r ON'
              ' r.id = i."reservationId" WHERE i."tenantId" = :t AND i."batchId" ='
              ' ANY(CAST(:ids AS uuid[])) AND i."deletedAt" IS NULL AND r.status IN'
              " ('Held', 'Paid') GROUP BY i.\"batchId\"", t=tenant_id, ids=batch_ids)


def batches(conn: Connection, tenant_id: str, medicine_ids: list) -> list[dict]:
    return fetch_all(conn, 'SELECT * FROM pharmacy_medicine_batches WHERE "tenantId" = :t AND'
                           ' "medicineId" = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL',
                     t=tenant_id, ids=medicine_ids)


# --- reservations ---------------------------------------------------------------

def find_pharmacy(conn: Connection, pharmacy_id, tenant: str):
    return fetch_one(
        conn, 'SELECT id, "isActive" FROM pharmacy_locations WHERE id = :id AND "tenantId" = :t'
              ' AND "deletedAt" IS NULL', id=pharmacy_id, t=tenant)


def patient_contact(conn: Connection, patient_id) -> dict:
    return fetch_one(conn, 'SELECT "fullName", phone FROM patients WHERE id = :id AND'
                           ' "deletedAt" IS NULL', id=patient_id) or {}


def insert_reservation(conn: Connection, values: dict):
    return insert(conn, "pharmacy_stock_reservations", values)


def insert_reservation_item(conn: Connection, values: dict):
    return insert(conn, "pharmacy_stock_reservation_items", values)


def reservation_items(conn: Connection, tenant_id: str, reservation_ids: list) -> list[dict]:
    return fetch_all(conn, 'SELECT * FROM pharmacy_stock_reservation_items WHERE "tenantId" = :t'
                           ' AND "reservationId" = ANY(CAST(:ids AS uuid[]))'
                           ' AND "deletedAt" IS NULL',
                     t=tenant_id, ids=[str(i) for i in reservation_ids])


def mark_released(conn: Connection, reservation_id, tenant: str, released_at, reason: str) -> dict:
    return dict(conn.execute(text(
        'UPDATE pharmacy_stock_reservations SET status = \'Released\', "releasedAt" = :at,'
        ' "releaseReason" = :why WHERE id = :id AND "tenantId" = :t RETURNING *'),
        {"at": released_at, "why": reason, "id": reservation_id, "t": tenant}).mappings().one())


def supersede_payment_links(conn: Connection, tenant: str, user_id, reservation_id) -> None:
    conn.execute(text(
        'UPDATE pharmacy_payment_links SET status = \'superseded\', "updatedBy" = :u,'
        ' "updatedAt" = now() WHERE "tenantId" = :t AND "subjectType" = \'reservation\''
        ' AND "subjectId" = :id AND status = \'created\' AND "deletedAt" IS NULL'),
        {"u": user_id, "t": tenant, "id": reservation_id})


def multiple_pharmacies(conn: Connection, tenant_id: str) -> bool:
    return bool(conn.execute(text(
        'SELECT "enableMultiplePharmacies" FROM pharmacy_pos_settings WHERE "tenantId" = :t'
        ' AND "deletedAt" IS NULL'), {"t": tenant_id}).scalar())

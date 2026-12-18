"""Pharmacy public SQL."""

from sqlalchemy import text

from app.core.pharmacy_common import fetch_one, insert, update
from app.modules.pharmacy_public.entity.pharmacy_public_entity import CONFIRMATIONS, REORDER_REQUESTS
from app.modules.prescription_fulfilment.service import prescription_fulfilment_service as fulfilment


def find_link_by_hash(conn, digest) -> dict | None:
    return fetch_one(conn, 'SELECT * FROM pharmacy_refill_confirmations WHERE "tokenHash" = :h'
                           ' AND "deletedAt" IS NULL LIMIT 1', h=digest)


def find_pending_request(conn, request_id, tenant_id):
    return fetch_one(conn, 'SELECT id FROM prescription_reorder_requests WHERE id = :i'
                           ' AND "tenantId" = :t AND status = \'Pending\''
                           ' AND "deletedAt" IS NULL', i=request_id, t=tenant_id)


def allows_home_delivery(conn, tenant_id) -> bool:
    return bool(fetch_one(conn, 'SELECT 1 AS x FROM pharmacy_pos_settings WHERE'
                                ' "tenantId" = :t AND "deletedAt" IS NULL AND'
                                ' "allowRefillHomeDelivery" LIMIT 1', t=tenant_id))


def find_prescription(conn, tenant, prescription_id) -> list[dict]:
    return fulfilment._rows(
        conn, 'SELECT p.id, p."appointmentId" FROM appointment_prescriptions p JOIN'
              ' appointments a ON a.id = p."appointmentId" AND a."deletedAt" IS NULL WHERE'
              ' p."tenantId" = :t AND p.id = :p AND p."deletedAt" IS NULL',
        {"t": tenant, "p": str(prescription_id)})


def prescription_items(conn, prescription_id) -> list[dict]:
    return fulfilment._rows(
        conn, 'SELECT * FROM appointment_prescription_items WHERE "prescriptionId" = :p'
              ' AND "deletedAt" IS NULL', {"p": prescription_id})


def active_medicines(conn, tenant) -> list[dict]:
    return fulfilment._rows(
        conn, 'SELECT id, code, name, "genericName", strength, "salesUnitLabel",'
              ' "purchaseUnitLabel", "unitsPerPurchaseUnit", "packSize" FROM'
              ' pharmacy_medicines WHERE "tenantId" = :t AND "isActive" AND'
              ' "deletedAt" IS NULL', {"t": tenant})


def find_open_request(conn, tenant, prescription_id):
    return fetch_one(conn, 'SELECT id FROM prescription_reorder_requests WHERE'
                           ' "tenantId" = :t AND "prescriptionId" = :p AND'
                           ' status = \'Pending\' AND "deletedAt" IS NULL'
                           ' ORDER BY "requestedAt" DESC LIMIT 1',
                     t=tenant, p=prescription_id)


def insert_request(conn, values: dict) -> dict:
    return insert(conn, REORDER_REQUESTS, values)


def mark_confirmed(conn, row, values: dict) -> dict:
    return update(conn, CONFIRMATIONS, row, values)


def patient_name(conn, patient_id):
    return fetch_one(conn, 'SELECT "fullName" FROM patients WHERE id = :i AND "deletedAt" IS NULL',
                     i=patient_id)


def patient_phone(conn, patient_id):
    return fetch_one(conn, 'SELECT phone FROM patients WHERE id = :i AND'
                           ' "deletedAt" IS NULL', i=patient_id)


def request_delivery(conn, address, phone, request_id, tenant_id) -> int:
    done = conn.execute(text(
        'UPDATE prescription_reorder_requests SET "fulfilmentMode" = \'delivery\','
        ' "deliveryAddress" = :a, "deliveryPhone" = :p, "updatedAt" = now() WHERE id = :i'
        ' AND "tenantId" = :t AND status = \'Pending\' AND "deletedAt" IS NULL'),
        {"a": address, "p": phone, "i": request_id, "t": tenant_id})
    return done.rowcount

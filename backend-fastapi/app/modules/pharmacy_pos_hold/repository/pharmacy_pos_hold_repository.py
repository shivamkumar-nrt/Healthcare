"""All SQL for POS stock holds. Receives an open connection."""

from app.core.pharmacy_common import fetch_one, insert
from app.modules.pharmacy_pos_hold.entity.pharmacy_pos_hold_entity import ITEM_TABLE, RESERVATION_TABLE


def patient_link(conn, tenant: str, patient_id):
    return fetch_one(conn, 'SELECT id FROM patient_tenant_links WHERE "patientId" = :p AND'
                           ' "tenantId" = :t AND "deletedAt" IS NULL', p=patient_id, t=tenant)


def patient_contact(conn, patient_id):
    return fetch_one(conn, 'SELECT "fullName", phone FROM patients WHERE id = :p', p=patient_id)


def insert_reservation(conn, values: dict):
    return insert(conn, RESERVATION_TABLE, values)


def insert_item(conn, values: dict):
    return insert(conn, ITEM_TABLE, values)


def paid_link(conn, tenant: str, reservation_id):
    return fetch_one(conn, 'SELECT amount, "amountPaid" FROM pharmacy_payment_links WHERE'
                           ' "tenantId" = :t AND "subjectType" = \'reservation\' AND'
                           ' "subjectId" = :r AND status = \'paid\' AND "deletedAt" IS NULL'
                           ' ORDER BY "paidAt" DESC LIMIT 1', t=tenant, r=reservation_id)

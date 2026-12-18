"""All SQL for the pharmacy office routes. Receives an open connection; owns no transactions."""

from app.core.pharmacy_common import fetch_all, fetch_one, insert, scalar, update
from app.modules.pharmacy_core2_office.entity.pharmacy_core2_office_entity import (
    EXPORT_TABLE, PIN_TABLE, SALE_TABLE, TEMPLATE_TABLE)


def pin_row(conn, user):
    return fetch_one(conn, 'SELECT * FROM pharmacy_approval_pins WHERE "tenantId" = :t AND'
                           ' "userId" = :u AND "deletedAt" IS NULL', t=user.tenant_id, u=user.id)


def save_pin(conn, existing, user, values: dict):
    if existing:
        return update(conn, PIN_TABLE, existing, values)
    return insert(conn, PIN_TABLE, {"tenantId": user.tenant_id, "userId": user.id, **values})


def discount_policies(conn, tenant: str):
    return fetch_all(conn, 'SELECT * FROM pharmacy_discount_policies WHERE "tenantId" = :t'
                           ' AND "isActive" AND "deletedAt" IS NULL', t=tenant)


def approver_users(conn, tenant: str):
    return fetch_all(conn, '''
        SELECT u.id, u."isActive", r.name "roleName", p."firstName", p."lastName", p.id "profileId"
          FROM users u
          LEFT JOIN roles r ON r.id = u."roleId" AND r."deletedAt" IS NULL
          LEFT JOIN user_profiles p ON p."userId" = u.id AND p."deletedAt" IS NULL
         WHERE u."tenantId" = :t AND u."deletedAt" IS NULL AND u.id IN (
               SELECT "userId" FROM pharmacy_approval_pins WHERE "tenantId" = :t
                AND "deletedAt" IS NULL)''', t=tenant)


def previous_export(conn, tenant: str, kind, date_from, date_to):
    return fetch_one(conn, 'SELECT * FROM pharmacy_export_logs WHERE "tenantId" = :t AND'
                           ' kind = :k AND "dateFrom" = :a AND "dateTo" = :b AND'
                           ' "deletedAt" IS NULL ORDER BY "createdAt" DESC LIMIT 1',
                     t=tenant, k=kind, a=date_from, b=date_to)


def user_profile_name(conn, user_id):
    return fetch_one(conn, 'SELECT "firstName", "lastName" FROM user_profiles WHERE'
                           ' "userId" = :u AND "deletedAt" IS NULL', u=user_id)


def insert_export(conn, values: dict):
    return insert(conn, EXPORT_TABLE, values)


def export_rows(conn, where: str, params: dict):
    return fetch_all(
        conn, 'SELECT * FROM pharmacy_export_logs WHERE "tenantId" = :t AND "deletedAt" IS NULL'
              f'{where} ORDER BY "createdAt" DESC LIMIT :n', **params)


def whatsapp_templates(conn, tenant: str):
    return fetch_all(
        conn, 'SELECT * FROM communication_templates WHERE "tenantId" = :t AND channel ='
              ' \'whatsapp\' AND "deletedAt" IS NULL', t=tenant)


def find_template(conn, tenant: str, event: str, language: str):
    return fetch_one(conn, 'SELECT * FROM communication_templates WHERE "tenantId" = :t AND'
                           ' "eventId" = :e AND channel = \'whatsapp\' AND language = :l'
                           ' AND "deletedAt" IS NULL', t=tenant, e=event, l=language)


def update_template(conn, existing, values: dict):
    return update(conn, TEMPLATE_TABLE, existing, values)


def insert_template(conn, values: dict):
    return insert(conn, TEMPLATE_TABLE, values)


def patient_sales(conn, where: str, ids: dict):
    return fetch_all(conn, f'SELECT * FROM pharmacy_pos_sales {where}'
                           ' ORDER BY "invoiceDate" DESC LIMIT 1000', **ids)


def patient_messages(conn, where: str, ids: dict):
    return fetch_all(conn, f'SELECT * FROM patient_communications {where}'
                           ' ORDER BY "occurredAt" DESC LIMIT 1000', **ids)


def refill_link_count(conn, where: str, ids: dict):
    return scalar(conn, f"SELECT COUNT(*) FROM (SELECT id FROM pharmacy_refill_confirmations"
                        f" {where} LIMIT 500) x", **ids)


def wallet_entries(conn, where: str, ids: dict):
    return fetch_all(conn, f'SELECT * FROM patient_wallet_entries {where}'
                           ' ORDER BY "createdAt" DESC LIMIT 1000', **ids)


def package_entitlements(conn, ids: dict):
    return fetch_all(conn, '''
        SELECT e."includedQty", e."claimedQty", k."packageName", m.name "medicineName"
          FROM pharmacy_package_entitlements e
          JOIN patient_packages k ON k.id = e."patientPackageId" AND k."deletedAt" IS NULL
          LEFT JOIN pharmacy_medicines m ON m.id = e."medicineId" AND m."deletedAt" IS NULL
         WHERE e."tenantId" = :t AND k."patientId" = :p AND e."deletedAt" IS NULL LIMIT 500''',
                     **ids)


def erase_messages(conn, live: str, ids: dict) -> int:
    return len(fetch_all(conn, 'UPDATE patient_communications SET "deletedAt" = now(),'
                               f' "updatedAt" = now() {live} RETURNING id', **ids))


def erase_refill_links(conn, where: str, ids: dict) -> int:
    return len(fetch_all(conn, f"DELETE FROM pharmacy_refill_confirmations {where} RETURNING id",
                         **ids))


def locked_sales(conn, live: str, ids: dict):
    return fetch_all(conn, f"SELECT * FROM pharmacy_pos_sales {live} LIMIT 5000 FOR UPDATE",
                     **ids)


def mask_sale(conn, sale: dict, values: dict):
    return update(conn, SALE_TABLE, dict(sale), values)


def h1_count(conn, live: str, ids: dict):
    return scalar(conn, f"SELECT COUNT(*) FROM pharmacy_schedule_h1_register {live}", **ids)

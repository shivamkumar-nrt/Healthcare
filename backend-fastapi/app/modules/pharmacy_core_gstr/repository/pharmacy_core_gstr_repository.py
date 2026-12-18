"""All SQL for the GST returns and the Tally export. Receives an open connection."""

from app.core.pharmacy_common import fetch_all, fetch_one, update
from app.modules.pharmacy_core_gstr.entity.pharmacy_core_gstr_entity import SETTINGS_TABLE

_LIVE_PROFILE = ('SELECT * FROM pharmacy_gst_profiles WHERE "tenantId" = :t AND "isActive"'
                 ' AND "deletedAt" IS NULL')


def branch_profile(conn, tenant_id: str, branch_id: str):
    return fetch_one(conn, _LIVE_PROFILE + ' AND "branchId" = :b LIMIT 1', t=tenant_id,
                     b=branch_id)


def clinic_profile(conn, tenant_id: str):
    return fetch_one(conn, _LIVE_PROFILE + ' AND "branchId" IS NULL LIMIT 1', t=tenant_id)


def branch_state(conn, tenant_id: str, branch_id: str):
    return fetch_one(conn, 'SELECT state FROM branches WHERE id = :b AND "tenantId" = :t'
                           ' AND "deletedAt" IS NULL', b=branch_id, t=tenant_id)


def profile_in_state(conn, tenant_id: str, state: str):
    return fetch_one(
        conn, 'SELECT p.* FROM pharmacy_gst_profiles p LEFT JOIN branches o ON o.id = p."branchId"'
              ' AND o."deletedAt" IS NULL WHERE p."tenantId" = :t AND p."isActive"'
              ' AND p."deletedAt" IS NULL AND LOWER(TRIM(COALESCE(o.state, p.state, \'\'))) = :s'
              ' ORDER BY p."createdAt" LIMIT 1', t=tenant_id, s=state)


def period_rows(conn, table: str, day: str, tenant_id: str, query: dict, order: str,
                extra: str = "") -> list:
    where = ['"tenantId" = :t', '"deletedAt" IS NULL',
             f"{day} BETWEEN CAST(:start AS date) AND CAST(:end AS date)"]
    params = {"t": tenant_id, "start": query["dateFrom"], "end": query["dateTo"]}
    if query.get("branchId"):
        where.append('"branchId" = :b')
        params["b"] = query["branchId"]
    return fetch_all(conn, f"SELECT * FROM {table} WHERE {' AND '.join(where)}{extra}"
                           f" ORDER BY {order}", **params)


def children(conn, table: str, column: str, parent_id) -> list:
    return fetch_all(conn, f'SELECT * FROM {table} WHERE "{column}" = :p AND "deletedAt" IS NULL',
                     p=parent_id)


def medicine_units(conn, medicine_id):
    return fetch_one(
        conn, 'SELECT "salesUnitLabel", "purchaseUnitLabel", "unitsPerPurchaseUnit"'
              ' FROM pharmacy_medicines WHERE id = :i AND "deletedAt" IS NULL',
        i=medicine_id)


def supplier_bills(conn, tenant_id: str, query: dict) -> list:
    return fetch_all(
        conn, 'SELECT b.*, s.name AS "supplierName", s.gstin AS "supplierGstin"'
              ' FROM pharmacy_supplier_bills b LEFT JOIN pharmacy_suppliers s'
              ' ON s.id = b."supplierId" AND s."deletedAt" IS NULL'
              ' WHERE b."tenantId" = :t AND b."deletedAt" IS NULL AND b."billDate"'
              ' BETWEEN CAST(:start AS date) AND CAST(:end AS date) AND b.status <> \'Cancelled\''
              ' ORDER BY b."billDate"', t=tenant_id, start=query["dateFrom"], end=query["dateTo"])


def recent_receipts(conn, tenant_id: str) -> list:
    return fetch_all(
        conn, 'SELECT * FROM pharmacy_goods_receipts WHERE "tenantId" = :t AND "deletedAt" IS NULL'
              ' ORDER BY "receiptDate" DESC LIMIT 500', t=tenant_id)


def open_supplier_bill_keys(conn, tenant_id: str) -> list:
    return fetch_all(conn, 'SELECT "supplierId", "supplierBillNo" FROM pharmacy_supplier_bills'
                           ' WHERE "tenantId" = :t AND "deletedAt" IS NULL'
                           " AND status <> 'Cancelled'", t=tenant_id)


def received_orders(conn, tenant_id: str) -> list:
    return fetch_all(
        conn, 'SELECT id FROM pharmacy_purchase_orders WHERE "tenantId" = :t'
              ' AND "deletedAt" IS NULL AND status::text = \'Received\''
              ' ORDER BY "receivedDate" DESC LIMIT 500', t=tenant_id)


def active_tax_rates(conn, tenant_id: str) -> list:
    return fetch_all(conn, 'SELECT "hsnCode", description FROM pharmacy_tax_rates'
                           ' WHERE "tenantId" = :t AND "isActive" AND "deletedAt" IS NULL'
                           ' ORDER BY "effectiveFrom" DESC', t=tenant_id)


def ledger_map_row(conn, tenant_id: str):
    return fetch_one(conn, 'SELECT "tallyLedgerMap" FROM pharmacy_pos_settings'
                           ' WHERE "tenantId" = :t AND "deletedAt" IS NULL', t=tenant_id)


def save_settings(conn, settings, values: dict) -> None:
    update(conn, SETTINGS_TABLE, settings, values)


def approved_write_offs(conn, tenant_id: str, query: dict) -> list:
    return fetch_all(
        conn, 'SELECT * FROM pharmacy_write_offs WHERE "tenantId" = :t AND "deletedAt" IS NULL'
              " AND status = 'Approved' AND \"approvedAt\" BETWEEN CAST(:start AS timestamp)"
              ' AND CAST(:end AS timestamp)', t=tenant_id, start=query["dateFrom"],
        end=f"{query['dateTo']} 23:59:59")

"""All SQL for COD remittances. Receives an open connection; owns no transactions."""

from app.core import pharmacy_common as common
from app.core.pharmacy_common import fetch_all, fetch_one
from app.common.pipes.pagination import paginate
from app.modules.pharmacy_cod_remittance.entity.pharmacy_cod_remittance_entity import LINES, PAGE, REMITTANCES


def outstanding_rows(conn, tenant: str, branch_id) -> list:
    return fetch_all(
        conn, 'SELECT d."courierId", c.name AS "courierName", COUNT(*) AS parcels,'
              ' COALESCE(SUM(d."codAmount"), 0) AS "codTotal",'
              ' MIN(d."deliveredAt") AS "oldestDeliveredAt" FROM pharmacy_deliveries d'
              ' JOIN pharmacy_couriers c ON c.id = d."courierId" WHERE d."tenantId" = :t'
              ' AND d."deletedAt" IS NULL AND d.mode = \'courier\''
              ' AND d."shipmentStatus" = \'delivered\' AND d."codAmount" > 0'
              ' AND (CAST(:b AS uuid) IS NULL OR d."branchId" = CAST(:b AS uuid))'
              f' AND NOT EXISTS (SELECT 1 FROM {LINES} l WHERE l."tenantId" = d."tenantId"'
              ' AND l."deliveryId" = d.id AND l."deletedAt" IS NULL)'
              ' GROUP BY d."courierId", c.name ORDER BY c.name', t=tenant, b=branch_id)


def find_courier(conn, tenant: str, courier_id: str):
    return common.find(conn, "pharmacy_couriers", tenant, courier_id, deleted=True)


def courier_deliveries(conn, tenant: str, courier_id: str, branch_id, fetch_limit: int) -> list:
    params = {"t": tenant, "c": courier_id}
    branch = ""
    if branch_id:
        branch = ' AND d."branchId" = :b'
        params["b"] = branch_id
    return fetch_all(
        conn, 'SELECT d.*, s."dueAmount" AS "saleDue", s."invoiceNumber" AS "saleInvoice",'
              ' s.code AS "saleCode" FROM pharmacy_deliveries d JOIN pharmacy_pos_sales s'
              ' ON s.id = d."saleId" AND s."deletedAt" IS NULL WHERE d."tenantId" = :t'
              ' AND d."deletedAt" IS NULL AND d."courierId" = :c AND d.mode = \'courier\''
              ' AND d."shipmentStatus" = \'delivered\' AND d."codAmount" > 0'
              f' AND NOT EXISTS (SELECT 1 FROM {LINES} l WHERE l."tenantId" = d."tenantId"'
              f' AND l."deliveryId" = d.id AND l."deletedAt" IS NULL){branch}'
              ' ORDER BY d."deliveredAt" ASC NULLS LAST, d."createdAt" ASC LIMIT :cap',
        cap=fetch_limit, **params)


def voucher_rows(conn, tenant: str, ids: list) -> list:
    return fetch_all(conn, 'SELECT "sourceId", "voucherNo" FROM pharmacy_vouchers WHERE'
                           ' "tenantId" = :t AND "sourceType" = \'COD Remittance\' AND'
                           ' "sourceEvent" = \'created\' AND "deletedAt" IS NULL AND'
                           ' "sourceId" = ANY(CAST(:ids AS uuid[]))', t=tenant, ids=ids)


def line_counts(conn, tenant: str, ids: list) -> list:
    return fetch_all(
        conn, f'SELECT "remittanceId", COUNT(*) AS n FROM {LINES} WHERE "tenantId" = :t AND'
              ' "deletedAt" IS NULL AND "remittanceId" = ANY(CAST(:ids AS uuid[]))'
              ' GROUP BY "remittanceId"', t=tenant, ids=ids)


def find_remittance(conn, tenant: str, row_id: str):
    return common.find(conn, REMITTANCES, tenant, row_id)


def remittance_lines(conn, tenant: str, row_id: str) -> list:
    return fetch_all(conn, f'SELECT * FROM {LINES} WHERE "tenantId" = :t AND "remittanceId" = :r'
                           ' AND "deletedAt" IS NULL ORDER BY "createdAt", id', t=tenant,
                     r=row_id)


def ref_exists(conn, tenant: str, courier_id, ref_upper: str):
    return fetch_one(conn, f'SELECT 1 AS x FROM {REMITTANCES} WHERE "tenantId" = :t AND'
                           ' "courierId" = :c AND "deletedAt" IS NULL AND UPPER("remittanceRef") = :r',
                     t=tenant, c=courier_id, r=ref_upper)


def find_ledger(conn, tenant: str, ledger_id: str):
    return common.find(conn, "pharmacy_ledger_accounts", tenant, ledger_id)


def lock_deliveries(conn, tenant: str, ids: list) -> list:
    return fetch_all(
        conn, 'SELECT * FROM pharmacy_deliveries WHERE "tenantId" = :t AND "deletedAt" IS NULL'
              ' AND id = ANY(CAST(:ids AS uuid[])) FOR UPDATE', t=tenant, ids=ids)


def remitted_lines(conn, tenant: str, ids: list) -> list:
    return fetch_all(
        conn, f'SELECT l."deliveryId", r."remittanceRef" FROM {LINES} l LEFT JOIN {REMITTANCES} r'
              ' ON r.id = l."remittanceId" AND r."deletedAt" IS NULL WHERE l."tenantId" = :t'
              ' AND l."deletedAt" IS NULL AND l."deliveryId" = ANY(CAST(:ids AS uuid[]))',
        t=tenant, ids=ids)


def lock_sales(conn, tenant: str, ids: list) -> list:
    return fetch_all(
        conn, 'SELECT * FROM pharmacy_pos_sales WHERE "tenantId" = :t AND "deletedAt" IS NULL'
              ' AND id = ANY(CAST(:ids AS uuid[])) FOR UPDATE', t=tenant, ids=ids)


def insert_remittance(conn, values: dict) -> dict:
    return common.insert(conn, REMITTANCES, values)


def insert_payment(conn, values: dict) -> dict:
    return common.insert(conn, "pharmacy_pos_sale_payments", values)


def insert_line(conn, values: dict) -> dict:
    return common.insert(conn, LINES, values)


def update_delivery(conn, delivery: dict, values: dict) -> dict:
    return common.update(conn, "pharmacy_deliveries", delivery, values)


def update_sale(conn, sale: dict, values: dict) -> dict:
    return common.update(conn, "pharmacy_pos_sales", sale, values)


def paginate_remittances(conn, tenant: str, query: dict, parsed: dict):
    where, params = ['r."tenantId" = :tenant', 'r."deletedAt" IS NULL'], {"tenant": tenant}
    for key, column in (("courierId", 'r."courierId"'), ("status", "r.status")):
        if query.get(key):
            where.append(f"{column} = :{key}")
            params[key] = query[key]
    if query.get("from"):
        where.append('r."remittedOn" >= :from_')
        params["from_"] = query["from"][:10]
    if query.get("to"):
        where.append('r."remittedOn" <= :to_')
        params["to_"] = query["to"][:10]
    return paginate(conn, parsed, PAGE, select="r.*", source=f"{REMITTANCES} r", where=where,
                    params=params)

"""All SQL for the nurse roster. Receives an open connection; owns no transactions."""

from app.modules.ipd_beds.service import ipd_beds_common_service as common
from app.modules.ipd_roster.entity.ipd_roster_entity import TABLE


def find_ward(conn, tenant_id, ward_id):
    return common.one(
        conn, 'SELECT w.id, w.name, b."branchId" FROM hospital_wards w'
        ' JOIN hospital_floors f ON f.id = w."floorId"'
        ' JOIN hospital_buildings b ON b.id = f."buildingId"'
        ' WHERE w.id = :id AND w."tenantId" = :t AND w."deletedAt" IS NULL',
        id=ward_id, t=tenant_id)


def find_shifts(conn, tenant_id, branches, days, ward_id):
    where = ['"tenantId" = :t', '"branchId" = ANY(CAST(:branches AS uuid[]))',
             '"shiftDate" = ANY(CAST(:days AS date[]))', '"deletedAt" IS NULL']
    if ward_id:
        where.append('"wardId" = :ward')
    return common.rows(
        conn, f"SELECT * FROM {TABLE} WHERE {' AND '.join(where)}"
        ' ORDER BY "shiftDate", shift, "dutyRole"',
        t=tenant_id, branches=branches, days=days, ward=ward_id)


def ward_names(conn, ward_ids):
    return common.rows(
        conn, 'SELECT id, name FROM hospital_wards WHERE id = ANY(CAST(:ids AS uuid[]))'
        ' AND "deletedAt" IS NULL', ids=ward_ids)


def find_ward_shifts(conn, tenant_id, ward_id, day, shift):
    return common.rows(
        conn, f'SELECT * FROM {TABLE} WHERE "tenantId" = :t AND "wardId" = :w'
        ' AND "shiftDate" = :d AND shift = :s AND "deletedAt" IS NULL ORDER BY "dutyRole"',
        t=tenant_id, w=ward_id, d=day, s=shift)


def count_handovers(conn, tenant_id, shift, ward_id, day):
    return common.one(
        conn, 'SELECT count(*) AS n FROM ipd_handovers h'
        ' JOIN ipd_admissions a ON a.id = h."admissionId"'
        ' JOIN hospital_beds hb ON hb.id = a."bedId"'
        ' JOIN procedure_rooms pr ON pr.id = hb."roomId"'
        ' WHERE h."tenantId" = :t AND h."deletedAt" IS NULL AND h.shift = :s'
        ' AND pr."wardId" = :w AND h."handedOverAt" >= :d'
        " AND h.\"handedOverAt\" < CAST(:d AS date) + INTERVAL '2 days'",
        t=tenant_id, s=shift, w=ward_id, d=day)["n"]


def find_same_shift(conn, tenant_id, ward_id, day, shift, nurse_id):
    return common.one(
        conn, f'SELECT id FROM {TABLE} WHERE "tenantId" = :t AND "wardId" = :w'
        ' AND "shiftDate" = CAST(:d AS date) AND shift = :s AND "nurseUserId" = :n'
        ' AND "deletedAt" IS NULL',
        t=tenant_id, w=ward_id, d=day, s=shift, n=nurse_id)


def find_nearby(conn, tenant_id, nurse_id, days):
    return common.rows(
        conn, f'SELECT "shiftDate", shift FROM {TABLE} WHERE "tenantId" = :t'
        ' AND "nurseUserId" = :n AND "shiftDate" = ANY(CAST(:days AS date[]))'
        ' AND "deletedAt" IS NULL',
        t=tenant_id, n=nurse_id, days=days)


def insert_shift(conn, values: dict):
    return common.insert(conn, TABLE, values)


def find_shift(conn, tenant_id, shift_id):
    return common.one(
        conn, f'SELECT * FROM {TABLE} WHERE id = :id AND "tenantId" = :t'
        ' AND "deletedAt" IS NULL', id=shift_id, t=tenant_id)


def soft_delete(conn, shift: dict, deleted_at) -> None:
    common.update(conn, TABLE, shift, {"deletedAt": deleted_at})


def find_store(conn, tenant_id, ward_id):
    return common.one(
        conn, 'SELECT id, name FROM pharmacy_department_stores WHERE "tenantId" = :t'
        ' AND "wardId" = :w AND "deletedAt" IS NULL LIMIT 1',
        t=tenant_id, w=ward_id)


def station_balances(conn, tenant_id, store_id):
    return common.rows(
        conn, 'SELECT sb."medicineId" AS medicine_id, m.name AS medicine_name,'
        ' sum(sb."stockQty") AS quantity, max(sb."reorderLevel") AS reorder_level'
        ' FROM pharmacy_stock_balances sb'
        ' LEFT JOIN pharmacy_medicines m ON m.id = sb."medicineId"'
        ' WHERE sb."tenantId" = :t AND sb."departmentStoreId" = :s'
        ' GROUP BY sb."medicineId", m.name'
        ' HAVING sum(sb."stockQty") <> 0 OR max(sb."reorderLevel") IS NOT NULL'
        " ORDER BY m.name", t=tenant_id, s=store_id)

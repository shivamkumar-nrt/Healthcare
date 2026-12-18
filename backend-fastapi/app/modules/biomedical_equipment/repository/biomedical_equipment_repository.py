"""All SQL for the equipment register and its contracts. Receives an open connection."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.core import biomedical as bme
from app.core.biomedical_rules import OPEN_TICKET_STATUSES
from app.modules.biomedical_equipment.entity.biomedical_equipment_entity import CONTRACT_COLUMNS


# ── Register ──

def list_equipment_page(conn: Connection, tenant_id: str, branches: list, query: dict,
                        page: int, limit: int):
    """(total, rows) of the equipment the filters match."""
    where = ['e."tenantId" = :t', 'e."deletedAt" IS NULL',
             'e."branchId" = ANY(CAST(:branches AS uuid[]))']
    params: dict = {"t": tenant_id, "branches": branches}
    for key, column in (("categoryId", "categoryId"), ("wardId", "wardId"),
                        ("status", "status"), ("criticality", "criticality")):
        if query.get(key):
            where.append(f'e."{column}" = :{key}')
            params[key] = query[key]
    if query.get("search"):
        escaped = query["search"].replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        params["term"] = f"%{escaped}%"
        where.append('(e."assetCode" ILIKE :term OR e.name ILIKE :term OR e.make ILIKE :term'
                     ' OR e.model ILIKE :term OR e."serialNumber" ILIKE :term)')
    clause = " AND ".join(where)
    total = conn.execute(text(f"SELECT count(*) FROM bme_equipment e WHERE {clause}"),
                         params).scalar_one()
    rows = bme.fetch(conn, f'{bme.EQUIPMENT_SELECT} WHERE {clause} ORDER BY e."assetCode" ASC'
                           " LIMIT :limit OFFSET :offset",
                     **params, limit=limit, offset=(page - 1) * limit)
    return total, rows


def ward_options(conn: Connection, tenant_id: str, branch_id: str) -> list[dict]:
    return bme.fetch(
        conn, "SELECT w.id, w.name FROM hospital_wards w"
              ' JOIN hospital_floors f ON f.id = w."floorId"'
              ' JOIN hospital_buildings b ON b.id = f."buildingId"'
              ' WHERE w."tenantId" = :t AND b."branchId" = :b'
              ' AND w."deletedAt" IS NULL AND w."isActive" = true ORDER BY w.name',
        t=tenant_id, b=branch_id)


def room_options(conn: Connection, tenant_id: str, branch_id: str) -> list[dict]:
    return bme.fetch(
        conn, 'SELECT r.id, r.name, r."wardId" FROM procedure_rooms r'
              ' WHERE r."tenantId" = :t AND r."branchId" = :b AND r."deletedAt" IS NULL'
              " ORDER BY r.name", t=tenant_id, b=branch_id)


def department_options(conn: Connection, tenant_id: str) -> list[dict]:
    return bme.fetch(
        conn, "SELECT d.id, d.name FROM departments d WHERE d.\"tenantId\" = :t"
              ' AND d."deletedAt" IS NULL AND d."isActive" = true ORDER BY d.name',
        t=tenant_id)


def find_category(conn: Connection, category_id: str, tenant_id: str) -> dict | None:
    return bme.fetch_one(
        conn, 'SELECT id, "isActive", "pmIntervalDays" FROM bme_categories WHERE id = :id'
              ' AND "tenantId" = :t AND "deletedAt" IS NULL', id=category_id, t=tenant_id)


def find_active_category(conn: Connection, category_id: str, tenant_id: str) -> dict | None:
    return bme.fetch_one(
        conn, 'SELECT id FROM bme_categories WHERE id = :id AND "tenantId" = :t'
              ' AND "isActive" = true AND "deletedAt" IS NULL', id=category_id, t=tenant_id)


def department_exists(conn: Connection, department_id: str, tenant_id: str) -> bool:
    return conn.execute(text('SELECT 1 FROM departments WHERE id = :id AND "tenantId" = :t'
                             ' AND "deletedAt" IS NULL'),
                        {"id": department_id, "t": tenant_id}).first() is not None


def vendor_exists(conn: Connection, vendor_id: str, tenant_id: str) -> bool:
    return conn.execute(text('SELECT 1 FROM bme_vendors WHERE id = :id AND "tenantId" = :t'
                             ' AND "deletedAt" IS NULL'),
                        {"id": vendor_id, "t": tenant_id}).first() is not None


def ward_in_branch(conn: Connection, ward_id: str, tenant_id: str, branch_id: str) -> bool:
    return conn.execute(text(
        "SELECT 1 FROM hospital_wards w JOIN hospital_floors f ON f.id = w.\"floorId\""
        ' JOIN hospital_buildings b ON b.id = f."buildingId" WHERE w.id = :w'
        ' AND w."tenantId" = :t AND b."branchId" = :b AND w."deletedAt" IS NULL'),
        {"w": ward_id, "t": tenant_id, "b": branch_id}).first() is not None


def find_room(conn: Connection, room_id: str, tenant_id: str, branch_id: str) -> dict | None:
    return bme.fetch_one(conn, 'SELECT "wardId" FROM procedure_rooms WHERE id = :r'
                               ' AND "tenantId" = :t AND "branchId" = :b AND "deletedAt" IS NULL',
                         r=room_id, t=tenant_id, b=branch_id)


def insert_equipment(conn: Connection, values: dict):
    return conn.execute(text(
        'INSERT INTO bme_equipment ("tenantId", "branchId", "assetCode", name, "categoryId",'
        ' make, model, "serialNumber", "departmentId", "wardId", "roomId", "locationNote",'
        " criticality, status, \"purchaseDate\", \"purchaseCost\", \"installationDate\","
        ' "supplierVendorId", "procedureAssetId", notes, "condemnedAt", "condemnReason",'
        ' "createdByUserId") VALUES (:t, :branchId, :code, :name, :categoryId, :make, :model,'
        " :serialNumber, :departmentId, :wardId, :roomId, :locationNote, :criticality,"
        " 'In Service', :purchaseDate, :purchaseCost, :installationDate, :supplierVendorId,"
        " NULL, :notes, NULL, NULL, :user) RETURNING id"), values).scalar_one()


def insert_pm_schedule(conn: Connection, values: dict) -> None:
    conn.execute(text(
        'INSERT INTO bme_pm_schedules ("tenantId", "branchId", "equipmentId", title,'
        ' "intervalDays", checklist, "nextDueDate", "lastDoneDate", "isActive",'
        ' "createdByUserId") VALUES (:t, :b, :e, \'Preventive maintenance\', :days,'
        " CAST('[]' AS jsonb), :due, NULL, true, :user)"), values)


def update_status(conn: Connection, status: str, equipment_id: str, was: str) -> int:
    return conn.execute(text(
        'UPDATE bme_equipment SET status = :status, "updatedAt" = now() WHERE id = :id'
        " AND status = :was AND \"deletedAt\" IS NULL"),
        {"status": status, "id": equipment_id, "was": was}).rowcount


def count_tickets(conn: Connection, equipment_id: str, down_only: bool) -> int:
    down = ' AND "equipmentDown" = true' if down_only else ""
    return conn.execute(text(
        'SELECT count(*) FROM bme_tickets WHERE "equipmentId" = :e AND "deletedAt" IS NULL'
        f" AND status = ANY(CAST(:open AS text[])){down}"),
        {"e": equipment_id, "open": list(OPEN_TICKET_STATUSES)}).scalar_one()


def condemn(conn: Connection, now, reason: str, equipment_id: str) -> None:
    conn.execute(text(
        "UPDATE bme_equipment SET status = 'Condemned', \"condemnedAt\" = :now,"
        ' "condemnReason" = :reason, "updatedAt" = now() WHERE id = :id AND "deletedAt" IS NULL'),
        {"now": now, "reason": reason, "id": equipment_id})


def deactivate_pm_schedules(conn: Connection, equipment_id: str) -> None:
    conn.execute(text(
        'UPDATE bme_pm_schedules SET "isActive" = false, "updatedAt" = now()'
        ' WHERE "equipmentId" = :id AND "isActive" = true AND "deletedAt" IS NULL'),
        {"id": equipment_id})


def history_count(conn: Connection, equipment_id: str) -> int:
    return conn.execute(text(
        'SELECT (SELECT count(*) FROM bme_contracts WHERE "equipmentId" = :id)'
        ' + (SELECT count(*) FROM bme_pm_visits WHERE "equipmentId" = :id)'
        ' + (SELECT count(*) FROM bme_calibrations WHERE "equipmentId" = :id)'
        ' + (SELECT count(*) FROM bme_tickets WHERE "equipmentId" = :id)'),
        {"id": equipment_id}).scalar_one()


def delete_pm_schedules(conn: Connection, equipment_id: str) -> None:
    conn.execute(text('UPDATE bme_pm_schedules SET "deletedAt" = now(), "updatedAt" = now()'
                      ' WHERE "equipmentId" = :id AND "deletedAt" IS NULL'), {"id": equipment_id})


def delete_equipment(conn: Connection, equipment_id: str) -> None:
    conn.execute(text('UPDATE bme_equipment SET "deletedAt" = now(), "updatedAt" = now()'
                      ' WHERE id = :id AND "deletedAt" IS NULL'), {"id": equipment_id})


# ── Import from Procedures ──

def importable_assets(conn: Connection, tenant_id: str) -> list[dict]:
    return bme.fetch(conn, (
        'SELECT a.id, a.code, a.name, a.category, a."branchId", a."serialNumber",'
        ' a."locationLabel", a.status::text AS status FROM procedure_equipment_assets a'
        ' WHERE a."tenantId" = :t AND a."deletedAt" IS NULL AND NOT EXISTS (SELECT 1'
        ' FROM bme_equipment e WHERE e."procedureAssetId" = a.id AND e."deletedAt" IS NULL)'
        " ORDER BY a.code LIMIT 500"), t=tenant_id)


def find_assets(conn: Connection, tenant_id: str, ids: list) -> list[dict]:
    return bme.fetch(conn, (
        'SELECT a.id, a.name, a."departmentId", a."branchId", a."locationLabel",'
        ' a.manufacturer, a."modelNumber", a."serialNumber", a."purchaseDate"::text AS'
        ' "purchaseDate", a."warrantyExpiryDate"::text AS "warrantyExpiryDate",'
        ' a.status::text AS status FROM procedure_equipment_assets a WHERE a."tenantId" = :t'
        ' AND a.id = ANY(CAST(:ids AS uuid[])) AND a."deletedAt" IS NULL'),
        t=tenant_id, ids=ids)


def advisory_lock(conn: Connection, key: str) -> None:
    conn.execute(text("SELECT pg_advisory_xact_lock(hashtext(:key))"), {"key": key})


def is_imported(conn: Connection, tenant_id: str, asset_id: str) -> bool:
    return conn.execute(text(
        'SELECT 1 FROM bme_equipment WHERE "tenantId" = :t AND "procedureAssetId" = :a'
        ' AND "deletedAt" IS NULL LIMIT 1'), {"t": tenant_id, "a": asset_id}).first() is not None


def insert_imported_equipment(conn: Connection, values: dict):
    return conn.execute(text(
        'INSERT INTO bme_equipment ("tenantId", "branchId", "assetCode", name,'
        ' "categoryId", make, model, "serialNumber", "departmentId", "wardId", "roomId",'
        ' "locationNote", criticality, status, "purchaseDate", "purchaseCost",'
        ' "installationDate", "supplierVendorId", "procedureAssetId", notes, "condemnedAt",'
        ' "condemnReason", "createdByUserId") VALUES (:t, :b, :code, :name, :cat, :make,'
        " :model, :serial, :dept, NULL, NULL, :note, 'Normal', :status, :purchased, NULL,"
        " NULL, NULL, :asset, NULL, NULL, NULL, :user) RETURNING id"), values).scalar_one()


def insert_warranty_contract(conn: Connection, values: dict) -> None:
    conn.execute(text(
        'INSERT INTO bme_contracts ("tenantId", "branchId", "equipmentId", "vendorId",'
        ' "contractType", "contractNumber", "startDate", "endDate", "contractValue",'
        ' "visitsPerYear", terms, "documentFileId", "cancelledAt", "cancelReason",'
        " \"createdByUserId\") VALUES (:t, :b, :e, NULL, 'Warranty', NULL, :start,"
        " :end, NULL, NULL, 'Imported from Procedures equipment', NULL, NULL, NULL,"
        " :user)"), values)


# ── Contracts ──

def list_contracts_page(conn: Connection, tenant_id: str, branches: list, query: dict,
                        today: str, soon: str, page: int, limit: int):
    """(total, rows) of the contracts in the requested state."""
    where = ['c."tenantId" = :t', 'c."deletedAt" IS NULL',
             'c."branchId" = ANY(CAST(:branches AS uuid[]))']
    params: dict = {"t": tenant_id, "branches": branches}
    if query.get("equipmentId"):
        where.append('c."equipmentId" = :equipment')
        params["equipment"] = query["equipmentId"]
    params["today"], params["soon"] = today, soon
    state = query.get("state")
    if state == "Cancelled":
        where.append('c."cancelledAt" IS NOT NULL')
    elif state == "Expired":
        where.append('c."cancelledAt" IS NULL AND c."endDate" < CAST(:today AS date)')
    elif state == "Expiring":
        where.append('c."cancelledAt" IS NULL AND c."endDate" >= CAST(:today AS date)'
                     ' AND c."endDate" <= CAST(:soon AS date)')
    elif state == "Renewal":
        # Ended or ending soon, and nothing on the item runs later than it.
        where.append('c."cancelledAt" IS NULL AND c."endDate" <= CAST(:soon AS date)')
        where.append('EXISTS (SELECT 1 FROM bme_equipment e WHERE e.id = c."equipmentId"'
                     " AND e.\"deletedAt\" IS NULL AND e.status <> 'Condemned')")
        where.append('NOT EXISTS (SELECT 1 FROM bme_contracts n WHERE n."equipmentId" ='
                     ' c."equipmentId" AND n."cancelledAt" IS NULL AND n."deletedAt" IS NULL'
                     ' AND n."endDate" > c."endDate")')
    elif state == "Active":
        where.append('c."cancelledAt" IS NULL AND c."endDate" >= CAST(:today AS date)')
    clause = " AND ".join(where)
    for key in ("today", "soon"):  # only the states that use a date bind it
        if f":{key}" not in clause:
            del params[key]
    total = conn.execute(text(f"SELECT count(*) FROM bme_contracts c WHERE {clause}"),
                         params).scalar_one()
    direction = "DESC" if state == "Expired" else "ASC"
    rows = bme.fetch(conn, f'SELECT {CONTRACT_COLUMNS} WHERE {clause}'
                           f' ORDER BY c."endDate" {direction} LIMIT :limit OFFSET :offset',
                     **params, limit=limit, offset=(page - 1) * limit)
    return total, rows


def contracts_of(conn: Connection, equipment_id: str) -> list[dict]:
    return bme.fetch(conn, (
        'SELECT id, "contractType", "contractNumber", "startDate"::text AS "startDate",'
        ' "endDate"::text AS "endDate" FROM bme_contracts WHERE "equipmentId" = :e'
        ' AND "cancelledAt" IS NULL AND "deletedAt" IS NULL'), e=equipment_id)


def insert_contract(conn: Connection, values: dict):
    return conn.execute(text(
        'INSERT INTO bme_contracts ("tenantId", "branchId", "equipmentId", "vendorId",'
        ' "contractType", "contractNumber", "startDate", "endDate", "contractValue",'
        ' "visitsPerYear", terms, "documentFileId", "cancelledAt", "cancelReason",'
        ' "createdByUserId") VALUES (:tenantId, :branchId, :equipmentId, :vendorId,'
        " :contractType, :contractNumber, :startDate, :endDate, :contractValue,"
        " :visitsPerYear, :terms, :documentFileId, :cancelledAt, :cancelReason, :user)"
        " RETURNING id"), values).scalar_one()


def find_contract(conn: Connection, contract_id: str, tenant_id: str, lock: bool = False):
    return bme.fetch_one(conn, f'SELECT {CONTRACT_COLUMNS} WHERE c.id = :id AND c."tenantId" = :t'
                               f' AND c."deletedAt" IS NULL{" FOR UPDATE" if lock else ""}',
                         id=contract_id, t=tenant_id)


def cancel_contract(conn: Connection, now, reason: str, contract_id: str) -> int:
    return conn.execute(text(
        'UPDATE bme_contracts SET "cancelledAt" = :now, "cancelReason" = :reason,'
        ' "updatedAt" = now() WHERE id = :id AND "cancelledAt" IS NULL AND "deletedAt" IS NULL'),
        {"now": now, "reason": reason, "id": contract_id}).rowcount


# ── Responses ──

def aggregates(conn: Connection, tenant_id: str, ids: list, today: str) -> list[dict]:
    return bme.fetch(conn, (
        'SELECT e.id, (SELECT min(p."nextDueDate")::text FROM bme_pm_schedules p WHERE'
        ' p."equipmentId" = e.id AND p."isActive" AND p."deletedAt" IS NULL) AS "nextPmDue",'
        ' (SELECT max(c."validUntil")::text FROM bme_calibrations c WHERE c."equipmentId" = e.id'
        " AND c.result = 'Pass' AND c.\"deletedAt\" IS NULL) AS \"calibrationValidUntil\","
        ' ct."endDate"::text AS "contractEndDate", ct."contractType" AS "contractType",'
        ' (SELECT count(*)::int FROM bme_tickets t WHERE t."equipmentId" = e.id AND'
        ' t."deletedAt" IS NULL AND t.status IN (\'Open\',\'Assigned\',\'In Progress\'))'
        ' AS "openTickets" FROM bme_equipment e LEFT JOIN LATERAL (SELECT c."endDate",'
        ' c."contractType" FROM bme_contracts c WHERE c."equipmentId" = e.id AND'
        ' c."cancelledAt" IS NULL AND c."deletedAt" IS NULL AND c."startDate" <='
        " CAST(:today AS date) ORDER BY (c.\"contractType\" = 'Warranty'), c.\"endDate\" DESC"
        ' LIMIT 1) ct ON true WHERE e."tenantId" = :t AND e.id = ANY(CAST(:ids AS uuid[]))'),
        t=tenant_id, ids=ids, today=today)


def equipment_names(conn: Connection, ids: list) -> list[dict]:
    return bme.fetch(
        conn, 'SELECT id, "assetCode", name FROM bme_equipment WHERE id = ANY(CAST(:ids AS uuid[]))',
        ids=ids)

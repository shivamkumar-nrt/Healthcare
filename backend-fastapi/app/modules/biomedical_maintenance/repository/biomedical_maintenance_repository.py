"""All SQL for biomedical maintenance. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.core import biomedical as bme
from app.core.ipd_second import save
from app.modules.biomedical_maintenance.entity.biomedical_maintenance_entity import SCHEDULE_COLUMNS


def vendor_exists(conn: Connection, tenant_id: str, vendor_id: str):
    return conn.execute(text('SELECT 1 FROM bme_vendors WHERE id = :id AND "tenantId" = :t'
                             ' AND "deletedAt" IS NULL'), {"id": vendor_id, "t": tenant_id}).first()


def schedule_rows(conn: Connection, where: list, params: dict, limit: int, offset: int) -> list:
    return bme.fetch(conn, (
        'SELECT p.id, p."equipmentId", e."assetCode", e.name AS "equipmentName", e."wardId",'
        ' e.criticality, p.title, p."intervalDays", p.checklist, p."nextDueDate"::text AS'
        ' "nextDueDate", p."lastDoneDate"::text AS "lastDoneDate", p."isActive",'
        " count(*) OVER () AS total FROM bme_pm_schedules p JOIN bme_equipment e ON"
        ' e.id = p."equipmentId" AND e."deletedAt" IS NULL WHERE p."tenantId" = :t'
        ' AND p."branchId" = ANY(CAST(:branches AS uuid[])) AND p."deletedAt" IS NULL AND '
        + " AND ".join(where) +
        ' ORDER BY p."isActive" DESC, p."nextDueDate", e."assetCode" LIMIT :limit OFFSET :offset'),
        **params, limit=limit, offset=offset)


def find_schedule(conn: Connection, schedule_id: str, tenant_id: str):
    return bme.fetch_one(conn, f'SELECT {SCHEDULE_COLUMNS} WHERE s.id = :id AND s."tenantId" = :t'
                               ' AND s."deletedAt" IS NULL', id=schedule_id, t=tenant_id)


def insert_schedule(conn: Connection, values: dict):
    return conn.execute(text(
        'INSERT INTO bme_pm_schedules ("tenantId", "branchId", "equipmentId", title,'
        ' "intervalDays", checklist, "nextDueDate", "lastDoneDate", "isActive",'
        ' "createdByUserId") VALUES (:t, :b, :e, :title, :days, CAST(:checklist AS jsonb),'
        " :due, NULL, true, :user) RETURNING id"), values).scalar_one()


def save_schedule(conn: Connection, row: dict, changes: dict) -> dict:
    return save(conn, "bme_pm_schedules", row, changes)


def roll_schedule(conn: Connection, schedule_id, was, next_due, last) -> int:
    return conn.execute(text(
        'UPDATE bme_pm_schedules SET "nextDueDate" = :next, "lastDoneDate" = :last,'
        ' "updatedAt" = now() WHERE id = :id AND "nextDueDate" = CAST(:was AS date)'
        ' AND "isActive" = true AND "deletedAt" IS NULL'),
        {"next": next_due, "last": last, "id": schedule_id, "was": was}).rowcount


def insert_visit(conn: Connection, values: dict):
    return conn.execute(text(
        'INSERT INTO bme_pm_visits ("tenantId", "branchId", "scheduleId", "equipmentId",'
        ' "doneOn", "doneByName", "vendorId", result, "checklistResults", notes,'
        ' "nextDueDate", "reportFileId", "recordedByUserId") VALUES (:t, :b, :s, :e, :done,'
        " :by, :vendor, :result, CAST(:results AS jsonb), :notes, :next, :report, :user)"
        ' RETURNING id, "createdAt"'), values).one()


def visit_rows(conn: Connection, tenant: str, equipment_id: str) -> list:
    return bme.fetch(conn, (
            'SELECT id, "createdAt", "scheduleId", "equipmentId", "doneOn"::text AS "doneOn",'
            ' "doneByName", "vendorId", result, "checklistResults", notes, "nextDueDate"::text AS'
            ' "nextDueDate", "reportFileId", "recordedByUserId" FROM bme_pm_visits WHERE'
            ' "tenantId" = :t AND "equipmentId" = :e AND "deletedAt" IS NULL'
            ' ORDER BY "doneOn" DESC, "createdAt" DESC LIMIT 200'),
            t=tenant, e=equipment_id)


def calibration_board(conn: Connection, tenant: str, branches: list, today, soon, states: list,
                      limit: int, offset: int) -> list:
    return bme.fetch(conn, (
            'WITH latest AS (SELECT DISTINCT ON (c."equipmentId") c."equipmentId",'
            ' c."calibratedOn", c."validUntil", c."certificateNumber", c.result FROM'
            ' bme_calibrations c WHERE c."tenantId" = :t AND c."deletedAt" IS NULL ORDER BY'
            ' c."equipmentId", c."calibratedOn" DESC, c."createdAt" DESC), board AS (SELECT'
            ' e.id AS "equipmentId", e."assetCode", e.name AS "equipmentName", e."wardId",'
            ' e.criticality, cat.name AS "categoryName", l."calibratedOn"::text AS'
            ' "lastCalibratedOn", l."validUntil"::text AS "validUntil", l."certificateNumber",'
            " l.result AS \"lastResult\", CASE WHEN l.\"equipmentId\" IS NULL THEN 'Never'"
            " WHEN l.result = 'Fail' OR l.\"validUntil\" < CAST(:today AS date) THEN 'Expired'"
            " WHEN l.\"validUntil\" <= CAST(:soon AS date) THEN 'Expiring' ELSE 'Valid' END AS"
            " state FROM bme_equipment e JOIN bme_categories cat ON cat.id = e.\"categoryId\""
            ' LEFT JOIN latest l ON l."equipmentId" = e.id WHERE e."tenantId" = :t AND'
            ' e."branchId" = ANY(CAST(:branches AS uuid[])) AND e."deletedAt" IS NULL AND'
            " e.status <> 'Condemned' AND (cat.\"calibrationIntervalDays\" IS NOT NULL OR"
            ' l."equipmentId" IS NOT NULL)) SELECT board.*, count(*) OVER () AS total FROM board'
            " WHERE state = ANY(CAST(:states AS text[])) ORDER BY array_position(ARRAY['Expired',"
            "'Never','Expiring','Valid'], state), \"validUntil\" NULLS FIRST, \"assetCode\""
            " LIMIT :limit OFFSET :offset"),
            t=tenant, branches=branches, today=today, soon=soon, states=states,
            limit=limit, offset=offset)


def calibration_rows(conn: Connection, tenant: str, equipment_id: str) -> list:
    return bme.fetch(conn, (
            'SELECT id, "createdAt", "equipmentId", "calibratedOn"::text AS "calibratedOn",'
            ' "validUntil"::text AS "validUntil", "vendorId", "agencyName", "certificateNumber",'
            ' result, notes, "certificateFileId", "recordedByUserId" FROM bme_calibrations WHERE'
            ' "tenantId" = :t AND "equipmentId" = :e AND "deletedAt" IS NULL'
            ' ORDER BY "calibratedOn" DESC, "createdAt" DESC LIMIT 200'),
            t=tenant, e=equipment_id)


def category_interval(conn: Connection, category_id):
    return bme.fetch_one(
        conn, 'SELECT "calibrationIntervalDays" FROM bme_categories WHERE id = :id'
              ' AND "deletedAt" IS NULL', id=category_id)


def insert_calibration(conn: Connection, values: dict):
    return conn.execute(text(
        'INSERT INTO bme_calibrations ("tenantId", "branchId", "equipmentId", "calibratedOn",'
        ' "validUntil", "vendorId", "agencyName", "certificateNumber", result, notes,'
        ' "certificateFileId", "recordedByUserId") VALUES (:t, :b, :e, :on, :until, :vendor,'
        " :agency, :number, :result, :notes, :file, :user) RETURNING id, \"createdAt\""),
        values).one()


def schedule_titles(conn: Connection, ids: list) -> list:
    return bme.fetch(
        conn, "SELECT id, title FROM bme_pm_schedules WHERE id = ANY(CAST(:ids AS uuid[]))",
        ids=ids)

"""All SQL for biomedical dashboard and reports. Reads only; receives an open connection."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.core import biomedical as bme
from app.core.biomedical_rules import OPEN_TICKET_STATUSES, utc_timestamp


def down_tickets(conn: Connection, equipment_ids: list[str], start, end) -> list[dict]:
    return bme.fetch(conn, (
        'SELECT t.id, t."equipmentId", t.status, t."equipmentDown", t."reportedAt",'
        ' t."resolvedAt", t."downtimeMinutes", t."ticketNumber" FROM bme_tickets t WHERE'
        ' t."equipmentId" = ANY(CAST(:ids AS uuid[])) AND t."deletedAt" IS NULL AND'
        " t.\"equipmentDown\" = true AND t.status <> 'Cancelled' AND t.\"reportedAt\" <"
        ' CAST(:end AS timestamp) AND (t."resolvedAt" IS NULL OR t."resolvedAt" >'
        " CAST(:start AS timestamp))"), ids=equipment_ids, start=utc_timestamp(start),
        end=utc_timestamp(end))


def equipment_by_status(conn: Connection, tenant: str, branches: list):
    return bme.fetch(conn, (
        'SELECT status AS label, count(*)::int AS count FROM bme_equipment WHERE "tenantId" ='
        ' :t AND "branchId" = ANY(CAST(:branches AS uuid[])) AND "deletedAt" IS NULL AND'
        " status <> 'Condemned' GROUP BY status"), t=tenant, branches=branches)


def dashboard_counts(conn: Connection, tenant: str, branches: list, today: str, soon_pm: str,
                     soon_expiry: str):
    return bme.fetch_one(conn, (
        'WITH eq AS (SELECT e.id, e."categoryId" FROM bme_equipment e WHERE e."tenantId" = :t'
        ' AND e."branchId" = ANY(CAST(:branches AS uuid[])) AND e."deletedAt" IS NULL AND'
        " e.status <> 'Condemned'), latest AS (SELECT DISTINCT ON (c.\"equipmentId\")"
        ' c."equipmentId", c."validUntil", c.result FROM bme_calibrations c JOIN eq ON'
        ' eq.id = c."equipmentId" WHERE c."deletedAt" IS NULL ORDER BY c."equipmentId",'
        ' c."calibratedOn" DESC, c."createdAt" DESC), needs AS (SELECT eq.id, l."validUntil",'
        ' l.result FROM eq JOIN bme_categories cat ON cat.id = eq."categoryId" LEFT JOIN'
        ' latest l ON l."equipmentId" = eq.id WHERE cat."calibrationIntervalDays" IS NOT NULL'
        ' OR l."equipmentId" IS NOT NULL) SELECT'
        ' (SELECT count(*)::int FROM bme_pm_schedules p JOIN eq ON eq.id = p."equipmentId"'
        ' WHERE p."isActive" AND p."deletedAt" IS NULL AND p."nextDueDate" <'
        ' CAST(:today AS date)) AS "pmOverdue",'
        ' (SELECT count(*)::int FROM bme_pm_schedules p JOIN eq ON eq.id = p."equipmentId"'
        ' WHERE p."isActive" AND p."deletedAt" IS NULL AND p."nextDueDate" BETWEEN'
        ' CAST(:today AS date) AND CAST(:soon_pm AS date)) AS "pmDueSoon",'
        ' (SELECT count(*)::int FROM needs WHERE "validUntil" IS NOT NULL AND'
        " (\"validUntil\" < CAST(:today AS date) OR result = 'Fail')) AS \"calibrationExpired\","
        " (SELECT count(*)::int FROM needs WHERE result = 'Pass' AND \"validUntil\" BETWEEN"
        ' CAST(:today AS date) AND CAST(:soon_expiry AS date)) AS "calibrationExpiring",'
        ' (SELECT count(*)::int FROM needs WHERE "validUntil" IS NULL) AS "calibrationNever",'
        ' (SELECT count(*)::int FROM bme_contracts c JOIN eq ON eq.id = c."equipmentId" WHERE'
        ' c."cancelledAt" IS NULL AND c."deletedAt" IS NULL AND c."endDate" BETWEEN'
        ' CAST(:today AS date) AND CAST(:soon_expiry AS date)) AS "contractsExpiring",'
        ' (SELECT count(*)::int FROM eq WHERE NOT EXISTS (SELECT 1 FROM bme_contracts c'
        ' WHERE c."equipmentId" = eq.id AND c."cancelledAt" IS NULL AND c."deletedAt" IS NULL'
        ' AND CAST(:today AS date) BETWEEN c."startDate" AND c."endDate")) AS'
        ' "itemsWithoutContract"'), t=tenant, branches=branches, today=today,
        soon_pm=soon_pm, soon_expiry=soon_expiry)


def open_tickets_by_priority(conn: Connection, tenant: str, branches: list):
    return bme.fetch(conn, (
        'SELECT priority AS label, count(*)::int AS count FROM bme_tickets WHERE "tenantId" ='
        ' :t AND "branchId" = ANY(CAST(:branches AS uuid[])) AND "deletedAt" IS NULL AND'
        " status IN ('Open','Assigned','In Progress') GROUP BY priority"),
        t=tenant, branches=branches)


def critical_equipment(conn: Connection, tenant: str, branches: list):
    return bme.fetch(conn, (
        'SELECT id, "assetCode", name, status, "wardId", "updatedAt" FROM bme_equipment WHERE'
        ' "tenantId" = :t AND "branchId" = ANY(CAST(:branches AS uuid[])) AND'
        " criticality = 'Critical' AND \"deletedAt\" IS NULL"), t=tenant, branches=branches)


def open_down_tickets(conn: Connection, ids: list):
    return bme.fetch(conn, (
        'SELECT "equipmentId", "reportedAt", "ticketNumber" FROM bme_tickets WHERE'
        ' "equipmentId" = ANY(CAST(:ids AS uuid[])) AND "equipmentDown" = true AND'
        ' "deletedAt" IS NULL AND status = ANY(CAST(:open AS text[])) ORDER BY "reportedAt" ASC'),
        ids=ids, open=list(OPEN_TICKET_STATUSES))


def equipment_list(conn: Connection, tenant: str, branches: list):
    return bme.fetch(conn, (
        'SELECT id, "assetCode", name, "categoryId", "wardId", "branchId", criticality, status'
        ' FROM bme_equipment WHERE "tenantId" = :t AND "branchId" = ANY(CAST(:branches AS'
        ' uuid[])) AND "deletedAt" IS NULL'), t=tenant, branches=branches)


def raised_tickets(conn: Connection, ids: list, start, end):
    return bme.fetch(conn, (
        'SELECT t.id, t."equipmentId", t.status, t."equipmentDown", t."reportedAt",'
        ' t."resolvedAt", t."downtimeMinutes" FROM bme_tickets t WHERE t."equipmentId" ='
        ' ANY(CAST(:ids AS uuid[])) AND t."deletedAt" IS NULL AND ((t."reportedAt" >='
        ' CAST(:start AS timestamp) AND t."reportedAt" < CAST(:end AS timestamp)) OR'
        ' (t."resolvedAt" >= CAST(:start AS timestamp) AND t."resolvedAt" <'
        " CAST(:end AS timestamp)))"), ids=ids, start=utc_timestamp(start),
        end=utc_timestamp(end))


def pm_summary(conn: Connection, ids: list, start_day: str, end_day: str, today: str):
    return conn.execute(text(
        'SELECT (SELECT count(*)::int FROM bme_pm_visits v WHERE v."equipmentId" ='
        ' ANY(CAST(:ids AS uuid[])) AND v."doneOn" BETWEEN CAST(:from AS date) AND'
        ' CAST(:to AS date)) AS done, (SELECT count(*)::int FROM bme_pm_visits v WHERE'
        ' v."equipmentId" = ANY(CAST(:ids AS uuid[])) AND v."doneOn" BETWEEN'
        " CAST(:from AS date) AND CAST(:to AS date) AND v.result = 'Fail') AS failed,"
        ' (SELECT count(*)::int FROM bme_calibrations c WHERE c."equipmentId" ='
        ' ANY(CAST(:ids AS uuid[])) AND c."calibratedOn" BETWEEN CAST(:from AS date) AND'
        ' CAST(:to AS date)) AS calibrations, (SELECT count(*)::int FROM bme_pm_schedules p'
        ' JOIN bme_equipment e ON e.id = p."equipmentId" WHERE p."equipmentId" ='
        ' ANY(CAST(:ids AS uuid[])) AND p."isActive" AND p."deletedAt" IS NULL AND'
        " e.status <> 'Condemned') AS \"pmPlans\", (SELECT count(*)::int FROM bme_pm_schedules"
        ' p JOIN bme_equipment e ON e.id = p."equipmentId" WHERE p."equipmentId" ='
        ' ANY(CAST(:ids AS uuid[])) AND p."isActive" AND p."deletedAt" IS NULL AND'
        " e.status <> 'Condemned' AND p.\"nextDueDate\" >= CAST(:today AS date))"
        ' AS "pmOnTime"'), {"ids": ids, "from": start_day, "to": end_day,
                              "today": today}).mappings().one()


def calibration_summary(conn: Connection, ids: list, today: str):
    return conn.execute(text(
        'WITH latest AS (SELECT DISTINCT ON (c."equipmentId") c."equipmentId",'
        ' c."validUntil", c.result FROM bme_calibrations c WHERE c."equipmentId" ='
        ' ANY(CAST(:ids AS uuid[])) AND c."deletedAt" IS NULL ORDER BY c."equipmentId",'
        ' c."calibratedOn" DESC, c."createdAt" DESC) SELECT count(*)::int AS needed,'
        " count(*) FILTER (WHERE l.result = 'Pass' AND l.\"validUntil\" >="
        ' CAST(:today AS date))::int AS valid FROM bme_equipment e JOIN bme_categories cat'
        ' ON cat.id = e."categoryId" LEFT JOIN latest l ON l."equipmentId" = e.id WHERE'
        " e.id = ANY(CAST(:ids AS uuid[])) AND e.status <> 'Condemned' AND"
        ' (cat."calibrationIntervalDays" IS NOT NULL OR l."equipmentId" IS NOT NULL)'),
        {"ids": ids, "today": today}).mappings().one()

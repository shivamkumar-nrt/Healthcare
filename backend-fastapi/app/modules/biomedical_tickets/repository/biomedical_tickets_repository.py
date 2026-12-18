"""All SQL for biomedical tickets. Receives an open connection; owns no transactions."""

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.core import biomedical as bme
from app.core.biomedical_rules import OPEN_TICKET_STATUSES
from app.modules.biomedical_tickets.entity.biomedical_tickets_entity import TICKET_COLUMNS


def list_page(conn: Connection, user, branches: list, query: dict, page: int, limit: int):
    """(total, rows) of the tickets the filters match, most urgent first."""
    where = ['t."tenantId" = :t', 't."deletedAt" IS NULL',
             't."branchId" = ANY(CAST(:branches AS uuid[]))']
    params: dict = {"t": user.tenant_id, "branches": branches}
    status = query.get("status") or "open"
    if status == "open":
        where.append('t.status = ANY(CAST(:open AS text[]))')
        params["open"] = list(OPEN_TICKET_STATUSES)
    elif status != "all":
        where.append("t.status = :status")
        params["status"] = status
    if query.get("equipmentId"):
        where.append('t."equipmentId" = :equipment')
        params["equipment"] = query["equipmentId"]
    if query.get("priority"):
        where.append("t.priority = :priority")
        params["priority"] = query["priority"]
    if query.get("mine"):
        where.append('(t."reportedByUserId" = :me OR t."assignedToUserId" = :me)')
        params["me"] = user.id
    clause = " AND ".join(where)
    total = conn.execute(text(f"SELECT count(*) FROM bme_tickets t WHERE {clause}"),
                         params).scalar_one()
    rows = bme.fetch(
        conn, f"SELECT {TICKET_COLUMNS} WHERE {clause} ORDER BY CASE t.priority WHEN"
              " 'Critical' THEN 0 WHEN 'High' THEN 1 WHEN 'Medium' THEN 2 ELSE 3 END ASC,"
              ' t."reportedAt" DESC LIMIT :limit OFFSET :offset',
        **params, limit=limit, offset=(page - 1) * limit)
    return total, rows


def find_ticket(conn: Connection, ticket_id: str, tenant_id: str) -> dict | None:
    return bme.fetch_one(conn, f'SELECT {TICKET_COLUMNS} WHERE t.id = :id AND t."tenantId" = :t'
                               ' AND t."deletedAt" IS NULL', id=ticket_id, t=tenant_id)


def events_of(conn: Connection, ticket_id: str) -> list[dict]:
    return bme.fetch(conn, 'SELECT "fromStatus", "toStatus", "byUserId", at, note'
                           ' FROM bme_ticket_events WHERE "ticketId" = :id ORDER BY at ASC',
                     id=ticket_id)


def manager_ids(conn: Connection, tenant_id: str, slug: str) -> list[dict]:
    return bme.fetch(conn, (
        'SELECT DISTINCT u.id FROM users u JOIN role_permissions rp ON rp."roleId" = u."roleId"'
        ' JOIN permissions p ON p.id = rp."permissionId" WHERE u."tenantId" = :t AND'
        ' u."deletedAt" IS NULL AND u."isActive" = true AND p.slug = :slug'),
        t=tenant_id, slug=slug)


def insert_event(conn: Connection, values: dict) -> None:
    conn.execute(text(
        'INSERT INTO bme_ticket_events ("tenantId", "ticketId", "fromStatus", "toStatus",'
        ' "byUserId", at, note) VALUES (:t, :ticket, :from, :to, :by, :at, :note)'), values)


def insert_ticket(conn: Connection, values: dict):
    return conn.execute(text(
        'INSERT INTO bme_tickets ("tenantId", "branchId", "ticketNumber", "equipmentId",'
        ' "wardId", problem, priority, status, "equipmentDown", "reportedByUserId",'
        ' "reportedAt", "assignedToUserId", "vendorId", "startedAt", "resolvedAt",'
        ' "closedAt", "rootCause", "actionTaken", "downtimeMinutes", "cancelReason") VALUES'
        " (:t, :b, :number, :e, :ward, :problem, :priority, 'Open', :down, :user, :now,"
        " NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL, NULL) RETURNING id"),
        values).scalar_one()


def set_breakdown(conn: Connection, equipment_id: str) -> None:
    conn.execute(text("UPDATE bme_equipment SET status = 'Breakdown', \"updatedAt\" = now()"
                      " WHERE id = :id"), {"id": equipment_id})


def vendor_exists(conn: Connection, vendor_id: str, tenant_id: str) -> bool:
    return conn.execute(text('SELECT 1 FROM bme_vendors WHERE id = :id AND "tenantId" = :t'
                             ' AND "deletedAt" IS NULL'),
                        {"id": vendor_id, "t": tenant_id}).first() is not None


def can_manage(conn: Connection, user_id: str, tenant_id: str, slug: str) -> bool:
    return conn.execute(text(
        'SELECT 1 FROM users u JOIN role_permissions rp ON rp."roleId" = u."roleId" JOIN'
        ' permissions p ON p.id = rp."permissionId" WHERE u.id = :u AND u."tenantId" = :t'
        " AND p.slug = :slug LIMIT 1"),
        {"u": user_id, "t": tenant_id, "slug": slug}).first() is not None


def update_status(conn: Connection, assignments: str, values: dict) -> int:
    """`assignments` is built from the PATCHABLE column names, never from a request."""
    return conn.execute(text(
        f'UPDATE bme_tickets SET status = :to{assignments}, "updatedAt" = now()'
        ' WHERE id = :id AND status = :was AND "deletedAt" IS NULL'), values).rowcount


def count_open_down(conn: Connection, equipment_id: str) -> int:
    return conn.execute(text(
        'SELECT count(*) FROM bme_tickets WHERE "equipmentId" = :e AND "equipmentDown" = true'
        ' AND status = ANY(CAST(:open AS text[])) AND "deletedAt" IS NULL'),
        {"e": equipment_id, "open": list(OPEN_TICKET_STATUSES)}).scalar_one()


def mark_breakdown(conn: Connection, equipment_id: str) -> None:
    conn.execute(text(
        "UPDATE bme_equipment SET status = 'Breakdown', \"updatedAt\" = now() WHERE id = :id"
        " AND status NOT IN ('Breakdown', 'Condemned')"), {"id": equipment_id})


def restore_in_service(conn: Connection, equipment_id: str) -> None:
    conn.execute(text(
        "UPDATE bme_equipment SET status = 'In Service', \"updatedAt\" = now() WHERE id = :id"
        " AND status = 'Breakdown'"), {"id": equipment_id})


def equipment_summaries(conn: Connection, ids: list) -> list[dict]:
    return bme.fetch(
        conn, 'SELECT id, "assetCode", name, criticality FROM bme_equipment'
              " WHERE id = ANY(CAST(:ids AS uuid[]))", ids=ids)


def alert_recipients(conn: Connection, tenant_id: str, branch_id: str, slugs: list) -> list[dict]:
    return bme.fetch(conn, (
        'SELECT DISTINCT u.id FROM users u JOIN role_permissions rp ON rp."roleId" = u."roleId"'
        ' JOIN permissions p ON p.id = rp."permissionId" WHERE u."tenantId" = :t AND'
        ' u."deletedAt" IS NULL AND u."isActive" = true AND p.slug = ANY(CAST(:slugs AS text[]))'
        ' AND (EXISTS (SELECT 1 FROM user_branch_assignments a WHERE a."userId" = u.id AND'
        ' a."branchId" = :b AND a."deletedAt" IS NULL) OR NOT EXISTS (SELECT 1 FROM'
        ' user_branch_assignments a WHERE a."userId" = u.id AND a."deletedAt" IS NULL))'),
        t=tenant_id, b=branch_id, slugs=slugs)


def active_branches(conn: Connection) -> list[dict]:
    return bme.fetch(conn, (
        'SELECT DISTINCT "tenantId", "branchId" FROM bme_equipment'
        " WHERE \"deletedAt\" IS NULL AND status <> 'Condemned'"))


def daily_counts(conn: Connection, tenant_id: str, branch_id: str, today, soon) -> dict | None:
    return bme.fetch_one(conn, (
        'SELECT (SELECT count(*)::int FROM bme_pm_schedules p JOIN bme_equipment e ON'
        ' e.id = p."equipmentId" AND e."deletedAt" IS NULL AND e.status <> \'Condemned\''
        ' WHERE p."tenantId" = :t AND p."branchId" = :b AND p."isActive" AND'
        ' p."deletedAt" IS NULL AND p."nextDueDate" < CAST(:today AS date)) AS "pmOverdue",'
        ' (SELECT count(*)::int FROM (SELECT DISTINCT ON (c."equipmentId") c."validUntil",'
        ' c.result FROM bme_calibrations c JOIN bme_equipment e ON e.id = c."equipmentId"'
        " AND e.\"deletedAt\" IS NULL AND e.status <> 'Condemned' WHERE c.\"tenantId\" = :t"
        ' AND c."branchId" = :b AND c."deletedAt" IS NULL ORDER BY c."equipmentId",'
        ' c."calibratedOn" DESC, c."createdAt" DESC) l WHERE l."validUntil" <='
        " CAST(:soon AS date) OR l.result = 'Fail') AS \"calibrationDue\","
        ' (SELECT count(*)::int FROM bme_contracts c JOIN bme_equipment e ON'
        ' e.id = c."equipmentId" AND e."deletedAt" IS NULL AND e.status <> \'Condemned\''
        ' WHERE c."tenantId" = :t AND c."branchId" = :b AND c."cancelledAt" IS NULL AND'
        ' c."deletedAt" IS NULL AND c."contractType" <> \'Warranty\' AND c."endDate" BETWEEN'
        ' CAST(:today AS date) AND CAST(:soon AS date)) AS "contractsExpiring"'),
        t=tenant_id, b=branch_id, today=today, soon=soon)

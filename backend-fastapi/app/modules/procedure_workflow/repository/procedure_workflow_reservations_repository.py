"""All SQL for procedure resource reservations. Runs inside the caller's transaction."""

from datetime import datetime

from sqlalchemy import text
from sqlalchemy.engine import Connection

from app.modules.procedure_workflow.entity.procedure_workflow_entity import LIVE


def release(conn: Connection, tenant_id: str, case_id, reason: str, status: str) -> None:
    conn.execute(text(
        'UPDATE procedure_resource_reservations SET status = :status, "releasedAt" = :now,'
        ' "releaseReason" = :reason, "updatedAt" = now() WHERE "scheduledCaseId" = :case'
        f" AND \"tenantId\" = :tenant AND status = 'Active' AND {LIVE}"),
        {"status": status, "reason": reason, "case": case_id, "tenant": tenant_id,
         "now": datetime.now()})


def has_conflict(conn: Connection, case: dict, kind: str, column: str, value, start,
                 end) -> bool:
    return conn.execute(text(
        'SELECT 1 FROM procedure_resource_reservations WHERE "tenantId" = :tenant AND'
        f' "resourceType" = :kind AND "{column}" = :value AND status = \'Active\' AND'
        ' "scheduledCaseId" != :case AND "startAt" < :end AND "endAt" > :start'
        f" AND {LIVE} LIMIT 1"),
        {"tenant": case["tenantId"], "kind": kind, "value": value, "case": case["id"],
         "start": start, "end": end}).first() is not None


def equipment_by_ids(conn: Connection, tenant_id: str, ids: list) -> dict:
    return {str(r["id"]): r for r in conn.execute(text(
        'SELECT * FROM procedure_equipment_assets WHERE id = ANY(CAST(:ids AS uuid[])) AND'
        f' "tenantId" = :tenant AND {LIVE}'),
        {"ids": ids, "tenant": tenant_id}).mappings()}


def active_reserved(conn: Connection, tenant_id: str, ids: list | None) -> list:
    return conn.execute(text(
        'SELECT "consumableId", COALESCE(SUM(quantity), 0) FROM procedure_resource_reservations'
        ' WHERE "tenantId" = :tenant AND "resourceType" = \'Consumable\' AND status = \'Active\''
        f' AND "consumableId" IS NOT NULL AND {LIVE}'
        + ("" if ids is None else ' AND "consumableId" = ANY(CAST(:ids AS uuid[]))')
        + ' GROUP BY "consumableId"'), {"tenant": tenant_id, "ids": ids}).all()


def consumables_by_ids(conn: Connection, tenant_id: str, ids: list) -> dict:
    return {str(r["id"]): r for r in conn.execute(text(
        'SELECT * FROM procedure_consumables WHERE id = ANY(CAST(:ids AS uuid[])) AND'
        f' "tenantId" = :tenant AND {LIVE}'),
        {"ids": ids, "tenant": tenant_id}).mappings()}


def release_consumables(conn: Connection, case: dict, consumed: list) -> None:
    conn.execute(text(
        'UPDATE procedure_resource_reservations SET status = (CASE WHEN "consumableId"::text ='
        " ANY(:consumed) THEN 'Consumed' ELSE 'Released' END)::"
        'procedure_resource_reservation_status_enum, "releasedAt" = :now,'
        " \"releaseReason\" = 'Actual procedure usage saved', \"updatedAt\" = now()"
        ' WHERE "tenantId" = :tenant AND "scheduledCaseId" = :case AND "resourceType" ='
        f" 'Consumable' AND status = 'Active' AND {LIVE}"),
        {"consumed": consumed, "now": datetime.now(),
         "tenant": case["tenantId"], "case": case["id"]})

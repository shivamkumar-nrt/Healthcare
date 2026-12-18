"""All SQL for blood bank expiry. Receives an open connection; owns no transactions."""

import uuid

from app.core.blood_bank import db, http
from app.core.blood_bank.state_machine import EXPIRABLE_COMPONENT_STATUSES
from app.core.blood_bank.utils import date_range
from app.modules.blood_bank_expiry.entity.blood_bank_expiry_entity import (
    BATCH_LIMIT, COMPONENT_CONFIG, COMPONENT_FILTERS, COMPONENTS, DISPOSALS, EVENT_CONFIG,
    EVENT_FILTERS, EVENTS, NEAR_EXPIRY_STATUSES, REQUESTS, RESERVATIONS)


def _quoted(values) -> str:
    return ", ".join(f"'{v}'" for v in values)


def _page_components(request, conn, tenant_id: str, query: dict, mapper, where: list,
                     params: dict):
    for column in COMPONENT_FILTERS:
        if query.get(column):
            where.append(f't."{column}" = :{column}')
            params[column] = query[column]
    return http.list_page(conn, request, COMPONENT_CONFIG, COMPONENTS, tenant_id, mapper,
                          where=tuple(where), params=params)


def page_near(request, conn, tenant_id: str, query: dict, mapper, horizon):
    return _page_components(
        request, conn, tenant_id, query, mapper,
        [f"t.status IN ({_quoted(NEAR_EXPIRY_STATUSES)})", 't."expiresAt" <= :horizon'],
        {"horizon": horizon})


def page_expired(request, conn, tenant_id: str, query: dict, mapper):
    return _page_components(request, conn, tenant_id, query, mapper,
                            ["t.status = 'EXPIRED'"], {})


def page_disposal_queue(request, conn, tenant_id: str, query: dict, mapper):
    return _page_components(request, conn, tenant_id, query, mapper, [
        "t.status IN ('EXPIRED', 'REJECTED')",
        'NOT EXISTS (SELECT 1 FROM blood_bank_disposals d WHERE d."componentId" = t.id'
        " AND d.status IN ('PENDING', 'UNDER_REVIEW', 'APPROVED')"
        ' AND d."deletedAt" IS NULL)',
    ], {})


def page_events(request, conn, tenant_id: str, query: dict, mapper):
    where, params = [], {}
    for column in EVENT_FILTERS:
        if query.get(column):
            where.append(f't."{column}" = :{column}')
            params[column] = query[column]
    date_range('t."occurredAt"', "occurred", query.get("from"), query.get("to"), where, params)
    return http.list_page(conn, request, EVENT_CONFIG, EVENTS, tenant_id, mapper,
                          where=tuple(where), params=params)


def insert_expiry_event(conn, component: dict, actor_user_id, event_type: str,
                        previous_status, new_status, reason) -> bool:
    """Written once per (component, type); False when the event already exists."""
    return db.execute(
        conn,
        f'INSERT INTO {EVENTS} (id, "tenantId", "componentId", "unitId", "bloodBankId",'
        ' "eventType", "previousStatus", "newStatus", "expiresAt", "occurredAt", "actorUserId",'
        " reason) VALUES (:id, :tenant, :component, :unit, :bank, :type, :previous, :new,"
        " :expires, :occurred, :actor, :reason) ON CONFLICT DO NOTHING RETURNING id",
        id=str(uuid.uuid4()), tenant=component["tenantId"], component=component["id"],
        unit=component["unitId"], bank=component["bloodBankId"], type=event_type,
        previous=previous_status, new=new_status, expires=component["expiresAt"],
        occurred=db.now(), actor=actor_user_id, reason=reason).first() is not None


def near_expiry_candidates(conn, tenant_id: str, now, horizon) -> list:
    return db.rows(
        conn,
        'SELECT c.id FROM blood_bank_components c WHERE c."tenantId" = :tenant'
        f' AND c."deletedAt" IS NULL AND c.status IN ({_quoted(NEAR_EXPIRY_STATUSES)})'
        ' AND c."expiresAt" > :now AND c."expiresAt" <= :horizon AND NOT EXISTS (SELECT 1'
        f' FROM {EVENTS} e WHERE e."componentId" = c.id AND e."eventType" = \'NEAR_EXPIRY\''
        ' AND e."deletedAt" IS NULL) ORDER BY c."expiresAt" LIMIT :batch',
        tenant=tenant_id, now=now, horizon=horizon, batch=BATCH_LIMIT)


def expirable_candidates(conn, tenant_id: str, now) -> list:
    return db.rows(
        conn,
        'SELECT id FROM blood_bank_components WHERE "tenantId" = :tenant'
        f' AND "deletedAt" IS NULL AND status IN ({_quoted(EXPIRABLE_COMPONENT_STATUSES)})'
        ' AND "expiresAt" <= :now ORDER BY "expiresAt" LIMIT :batch',
        tenant=tenant_id, now=now, batch=BATCH_LIMIT)


def lapsed_reservations(conn, tenant_id: str, now) -> list:
    return db.rows(
        conn,
        'SELECT id, "componentId" FROM blood_bank_reservations WHERE "tenantId" = :tenant'
        ' AND "deletedAt" IS NULL AND status = \'ACTIVE\' AND "expiresAt" IS NOT NULL'
        ' AND "expiresAt" <= :now ORDER BY "expiresAt" LIMIT :batch',
        tenant=tenant_id, now=now, batch=BATCH_LIMIT)


def find_component(conn, tenant_id: str, component_id):
    return db.find_one(conn, COMPONENTS, tenant_id, id=component_id)


def find_active_reservation(conn, tenant_id: str, **equals):
    return db.find_one(conn, RESERVATIONS, tenant_id, status="ACTIVE", **equals)


def update_reservation(conn, reservation: dict, values: dict):
    return db.update(conn, RESERVATIONS, reservation, values)


# Scheduler reads.

def tenants_with_blood_bank(conn) -> list:
    return db.rows(
        conn, 'SELECT DISTINCT "tenantId" FROM blood_banks WHERE "deletedAt" IS NULL')


def count_near_expiry(conn, tenant_id: str, now, horizon):
    return db.scalar(
        conn, 'SELECT count(*) FROM blood_bank_components WHERE "tenantId" = :tenant'
              ' AND "deletedAt" IS NULL AND status IN (\'AVAILABLE\', \'QUARANTINE\','
              " 'RESERVED') AND \"expiresAt\" > :now AND \"expiresAt\" <= :horizon",
        tenant=tenant_id, now=now, horizon=horizon)


def count_expired(conn, tenant_id: str):
    return db.count(conn, COMPONENTS, tenant_id, status="EXPIRED")


def available_by_group(conn, tenant_id: str, now) -> list:
    return db.rows(
        conn, 'SELECT "bloodGroup", count(*) AS count FROM blood_bank_components'
              ' WHERE "tenantId" = :tenant AND "deletedAt" IS NULL AND status = \'AVAILABLE\''
              ' AND "expiresAt" > :now GROUP BY "bloodGroup"',
        tenant=tenant_id, now=now)


def count_open_disposals(conn, tenant_id: str):
    return db.count(conn, DISPOSALS, tenant_id, status=["PENDING", "UNDER_REVIEW"])


def count_open_requests(conn, tenant_id: str):
    return db.count(conn, REQUESTS, tenant_id, status=["SUBMITTED", "PENDING"])

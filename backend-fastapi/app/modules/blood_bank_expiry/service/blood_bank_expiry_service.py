"""Port of blood-bank-expiry.service.ts: the expiry lists and expiry detection."""

import logging
import math
import uuid
from datetime import datetime

from sqlalchemy.engine import Connection, Engine

from app.core.blood_bank import core, db
from app.core.blood_bank.constants import SYSTEM_ACTOR_ID
from app.core.blood_bank.state_machine import EXPIRABLE_COMPONENT_STATUSES
from app.core.blood_bank.utils import hours_from_now
from app.common.pipes.pagination import parse_query
from app.modules.blood_bank_expiry.repository import blood_bank_expiry_repository as repo
from app.modules.blood_bank_expiry.entity.blood_bank_expiry_entity import (
    COMPONENT_KEYS, EVENT_KEYS, NEAR_EXPIRY_STATUSES)

logger = logging.getLogger("klinivate")

def component_response(component: dict, now: datetime) -> dict:
    hours = (component["expiresAt"] - now).total_seconds() / 3600
    hours = math.floor(hours * 10 + 0.5) / 10
    return {
        **{k: component[k] for k in COMPONENT_KEYS},
        "expiresAt": db.iso(component["expiresAt"]),
        "hoursToExpiry": int(hours) if hours.is_integer() else hours,
    }


def event_response(event: dict) -> dict:
    return {
        **{k: event[k] for k in EVENT_KEYS},
        "expiresAt": db.iso(event["expiresAt"]),
        "occurredAt": db.iso(event["occurredAt"]),
        "actorUserId": event["actorUserId"],
        "reason": event["reason"],
    }


def list_near(request, tenant_id: str, query: dict):
    with request.app.state.engine.connect() as conn:
        hours = core.get_settings(conn, tenant_id)["nearExpiryHours"]
        if not hours or hours <= 0:
            # Fail safe: no invented default for a regulatory threshold.
            limit = parse_query(request)["limit"]
            return [], {
                "itemsPerPage": 20 if limit is None else limit, "totalItems": 0,
                "currentPage": 1, "totalPages": 0, "sortBy": [], "thresholdConfigured": False,
                "message": "Near-expiry threshold is not configured. Set nearExpiryHours in"
                           " blood bank settings.",
            }, {}
        now = db.now()
        data, meta, links = repo.page_near(
            request, conn, tenant_id, query, lambda row: component_response(row, now),
            hours_from_now(db.now(), hours))
        return data, {**meta, "thresholdConfigured": True}, links


def list_expired(request, tenant_id: str, query: dict):
    with request.app.state.engine.connect() as conn:
        now = db.now()
        return repo.page_expired(request, conn, tenant_id, query,
                                 lambda row: component_response(row, now))


def list_disposal_queue(request, tenant_id: str, query: dict):
    """Expired or rejected stock that nobody has yet asked to dispose of."""
    with request.app.state.engine.connect() as conn:
        now = db.now()
        return repo.page_disposal_queue(request, conn, tenant_id, query,
                                        lambda row: component_response(row, now))


def list_events(request, tenant_id: str, query: dict):
    with request.app.state.engine.connect() as conn:
        return repo.page_events(request, conn, tenant_id, query, event_response)


def record_expiry_event(conn: Connection, actor_user_id: str | None, component: dict,
                        event_type: str, previous_status: str | None,
                        new_status: str | None, reason: str | None) -> bool:
    """Written once per (component, type); False when the event already exists."""
    return repo.insert_expiry_event(conn, component, actor_user_id, event_type,
                                    previous_status, new_status, reason)


def detect_for_tenant(engine: Engine, tenant_id: str, actor: core.Ctx | None,
                      now: datetime | None = None) -> dict:
    """Expiry detection for one tenant. Safe to run repeatedly and concurrently with
    itself: events are write-once per (component, type), and every status change
    re-checks the row under its lock. `actor` None is the scheduler."""
    now = now or db.now()
    ctx = actor or core.Ctx(SYSTEM_ACTOR_ID, tenant_id, "TENANT", str(uuid.uuid4()),
                            user_agent="blood-bank-expiry-scheduler")
    summary = {"nearExpiry": 0, "expired": 0, "reservationsReleased": 0, "failed": 0}

    _detect_near_expiry(engine, tenant_id, actor, now, summary)
    _expire_components(engine, ctx, now, summary)
    _lapse_reservations(engine, ctx, now, summary)

    if summary["nearExpiry"] + summary["expired"] + summary["reservationsReleased"] > 0:
        _audit_run(engine, ctx, actor, summary)
    return summary


def _attempt(phase: str, tenant_id: str, record_id: str, summary: dict, work) -> None:
    """One record per transaction: a failure rolls back only that item."""
    try:
        work()
    except Exception as error:
        summary["failed"] += 1
        logger.warning("Blood bank %s failed for tenant %s, record %s: %s", phase, tenant_id,
                       record_id, type(error).__name__)


def _detect_near_expiry(engine, tenant_id, actor, now, summary) -> None:
    with engine.connect() as conn:
        hours = core.get_settings(conn, tenant_id)["nearExpiryHours"]
        if not hours or hours <= 0:
            return
        candidates = repo.near_expiry_candidates(conn, tenant_id, now, hours_from_now(now, hours))
    actor_id = actor.user_id if actor else None

    for candidate in candidates:
        def work():
            with engine.begin() as conn:
                component = repo.find_component(conn, tenant_id, candidate["id"])
                if not component or component["status"] not in NEAR_EXPIRY_STATUSES:
                    return
                created = record_expiry_event(
                    conn, actor_id, component, "NEAR_EXPIRY", component["status"], None,
                    "Within the near-expiry threshold")
                if created:
                    core.record_event(
                        conn, tenant_id, unit_id=component["unitId"],
                        component_id=component["id"], event_type="NEAR_EXPIRY",
                        actor_user_id=actor_id, from_status=component["status"],
                        to_status=component["status"],
                        data={"expiresAt": db.iso(component["expiresAt"])})
            if created:
                summary["nearExpiry"] += 1

        _attempt("near-expiry", tenant_id, candidate["id"], summary, work)


def _system_actor(ctx: core.Ctx) -> str | None:
    return None if ctx.user_id == SYSTEM_ACTOR_ID else ctx.user_id


def _expire_components(engine, ctx, now, summary) -> None:
    tenant_id = ctx.tenant_id
    with engine.connect() as conn:
        candidates = repo.expirable_candidates(conn, tenant_id, now)

    for candidate in candidates:
        def work():
            released = 0
            with engine.begin() as conn:
                component = core.lock_component(conn, tenant_id, candidate["id"])
                previous = component["status"]
                if previous not in EXPIRABLE_COMPONENT_STATUSES or component["expiresAt"] > now:
                    return
                if previous == "RESERVED":
                    released = _release_active_reservation(conn, ctx, component,
                                                           "Component expired")
                core.move_component(
                    conn, ctx, component, "EXPIRED", event_type="EXPIRED",
                    reason="Passed its expiry date",
                    data={"expiresAt": db.iso(component["expiresAt"])})
                record_expiry_event(conn, _system_actor(ctx), component, "EXPIRED", previous,
                                    "EXPIRED", "Passed its expiry date")
            summary["expired"] += 1
            summary["reservationsReleased"] += released

        _attempt("expire", tenant_id, candidate["id"], summary, work)


def _lapse_reservations(engine, ctx, now, summary) -> None:
    tenant_id = ctx.tenant_id
    with engine.connect() as conn:
        due = repo.lapsed_reservations(conn, tenant_id, now)

    for row in due:
        def work():
            with engine.begin() as conn:
                component = core.lock_component(conn, tenant_id, row["componentId"])
                reservation = repo.find_active_reservation(conn, tenant_id, id=row["id"])
                if not reservation or not reservation["expiresAt"] \
                        or reservation["expiresAt"] > now:
                    return
                # An expired component must never go back on the shelf; the expiry pass
                # owns that case and releases the reservation itself.
                if component["expiresAt"] <= now:
                    return
                repo.update_reservation(conn, reservation, {
                    "status": "EXPIRED", "releasedAt": now,
                    "releaseReason": "Reservation lapsed"})
                if component["status"] == "RESERVED":
                    core.move_component(
                        conn, ctx, component, "AVAILABLE", event_type="RESERVATION_RELEASED",
                        ref_type="reservation", ref_id=reservation["id"],
                        reason="Reservation lapsed")
            summary["reservationsReleased"] += 1

        _attempt("reservation-lapse", tenant_id, row["id"], summary, work)


def _release_active_reservation(conn, ctx, component: dict, reason: str) -> int:
    """Marks the ACTIVE reservation EXPIRED; the caller then moves the component."""
    reservation = repo.find_active_reservation(conn, component["tenantId"],
                                               componentId=component["id"])
    if not reservation:
        return 0
    repo.update_reservation(conn, reservation,
                            {"status": "EXPIRED", "releasedAt": db.now(), "releaseReason": reason})
    core.record_event(
        conn, component["tenantId"], unit_id=component["unitId"], component_id=component["id"],
        event_type="RESERVATION_RELEASED", actor_user_id=_system_actor(ctx),
        ref_type="reservation", ref_id=reservation["id"], data={"reason": reason})
    return 1


def _audit_run(engine, ctx: core.Ctx, actor: core.Ctx | None, summary: dict) -> None:
    try:
        entry = ctx if actor else core.Ctx(ctx.user_id, ctx.tenant_id, None, ctx.request_id,
                                           ctx.ip, ctx.user_agent)
        with engine.begin() as conn:
            core.audit(conn, entry, "UPDATE", "blood_bank_expiry_run", ctx.tenant_id, None,
                       dict(summary))
    except Exception as error:
        logger.warning("Could not audit expiry run for tenant %s: %s", ctx.tenant_id,
                       type(error).__name__)

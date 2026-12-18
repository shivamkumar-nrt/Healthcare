"""Port of blood-bank-expiry.scheduler.ts: hourly housekeeping. Detects expiry for every
tenant that runs a blood bank, then raises staff alerts (counts only, never donor or
patient data), upserted per (entityType, entityId) so a re-run refreshes one row."""

import logging
import os
import threading
from datetime import datetime

from sqlalchemy.engine import Engine

from app.core.blood_bank import core, db
from app.core.blood_bank.constants import BLOOD_GROUPS
from app.core.blood_bank.notify import create_blood_bank_alert_notifications
from app.core.blood_bank.utils import hours_from_now
from app.modules.blood_bank_expiry.repository import blood_bank_expiry_repository as repo
from app.modules.blood_bank_expiry.service import blood_bank_expiry_service as service

logger = logging.getLogger("klinivate")

ENTITY_TYPE = "blood_bank_alert"
EXPIRY_AUDIENCE = ["tenant:blood_bank.expiry:read", "tenant:blood_bank.expiry:update"]
STOCK_AUDIENCE = ["tenant:blood_bank.inventory:read", "tenant:blood_bank.dashboard:read"]
DISPOSAL_AUDIENCE = ["tenant:blood_bank.disposal:review", "tenant:blood_bank.disposal:approve"]
REQUEST_AUDIENCE = ["tenant:blood_bank.request:approve", "tenant:blood_bank.crossmatch:create"]

# A slow tick must not overlap the next one.
_running = threading.Lock()


def run_tick(engine: Engine, now: datetime | None = None) -> None:
    # Opt-out, like the pharmacy jobs: an unset variable must never switch the jobs off.
    if os.environ.get("BLOOD_BANK_SCHEDULER_ENABLED") == "false":
        logger.warning("Blood bank expiry tick skipped - BLOOD_BANK_SCHEDULER_ENABLED=false.")
        return
    if not _running.acquire(blocking=False):
        logger.warning("Blood bank expiry tick skipped - previous tick still running.")
        return
    try:
        now = now or db.now()
        with engine.connect() as conn:
            tenants = _tenants(conn)
        for tenant_id in tenants:
            # One tenant's failure never stops the others.
            try:
                summary = service.detect_for_tenant(engine, tenant_id, None, now)
                if summary["failed"] > 0:
                    logger.warning("Blood bank expiry for tenant %s: %s record(s) failed and"
                                   " will be retried next tick.", tenant_id, summary["failed"])
                raise_alerts(engine, tenant_id, now)
            except Exception as error:
                logger.warning("Blood bank expiry tick failed for tenant %s: %s", tenant_id,
                               type(error).__name__)
    finally:
        _running.release()


def _tenants(conn) -> list[str]:
    """Every tenant that runs a blood bank."""
    return [r["tenantId"] for r in repo.tenants_with_blood_bank(conn)]


def raise_alerts(engine: Engine, tenant_id: str, now: datetime) -> None:
    alerts = []
    with engine.connect() as conn:
        settings = core.get_settings(conn, tenant_id)
        hours = settings["nearExpiryHours"]
        if hours and hours > 0:
            near = repo.count_near_expiry(conn, tenant_id, now, hours_from_now(now, hours))
            if near > 0:
                alerts.append(dict(
                    event_id="blood_bank_near_expiry", key="near-expiry",
                    title=f"Blood components nearing expiry: {near}",
                    message=f"{near} blood component(s) expire within {hours} hour(s).",
                    permission_slugs=EXPIRY_AUDIENCE, action_url="/blood-bank/expiry/near",
                    action_label="Review near-expiry stock"))

        expired = repo.count_expired(conn, tenant_id)
        if expired > 0:
            alerts.append(dict(
                event_id="blood_bank_expired", key="expired",
                title=f"Expired blood components: {expired}",
                message=f"{expired} expired blood component(s) are awaiting disposal.",
                permission_slugs=EXPIRY_AUDIENCE, action_url="/blood-bank/expiry/expired",
                action_label="Review expired stock", kind="error"))

        threshold = settings["criticalStockThreshold"]
        if threshold is not None:
            counts = {r["bloodGroup"]: r["count"] for r in repo.available_by_group(conn, tenant_id, now)}
            critical = [(g, counts.get(g, 0)) for g in BLOOD_GROUPS
                        if counts.get(g, 0) < threshold]
            if critical:
                listed = ", ".join(f"{g} ({n})" for g, n in critical)
                alerts.append(dict(
                    event_id="blood_bank_critical_stock", key="critical-stock",
                    title=f"Critical blood stock: {len(critical)} group(s)",
                    message=f"Available units below {threshold}: {listed}.",
                    permission_slugs=STOCK_AUDIENCE, action_url="/blood-bank/inventory",
                    action_label="Review stock", kind="error"))

        disposals = repo.count_open_disposals(conn, tenant_id)
        if disposals > 0:
            alerts.append(dict(
                event_id="blood_bank_disposal_pending", key="disposal-pending",
                title=f"Disposals awaiting action: {disposals}",
                message=f"{disposals} disposal request(s) are waiting for review or approval.",
                permission_slugs=DISPOSAL_AUDIENCE, action_url="/blood-bank/disposals",
                action_label="Review disposals", kind="info"))

        requests = repo.count_open_requests(conn, tenant_id)
        if requests > 0:
            alerts.append(dict(
                event_id="blood_bank_request_pending", key="request-pending",
                title=f"Blood requests pending: {requests}",
                message=f"{requests} blood request(s) are waiting for a decision.",
                permission_slugs=REQUEST_AUDIENCE, action_url="/blood-bank/requests",
                action_label="Review requests", kind="info"))

    for alert in alerts:
        _notify(engine, tenant_id, **alert)


def _notify(engine: Engine, tenant_id: str, *, key: str, event_id: str,
            permission_slugs: list, **alert) -> None:
    """A notification failure must never fail the detection that already ran."""
    try:
        recipients = create_blood_bank_alert_notifications(
            engine, tenant_id, event_id=event_id, permission_slugs=permission_slugs,
            entity_type=ENTITY_TYPE, entity_id=f"{tenant_id}:{key}", **alert)
        if recipients == 0:
            logger.warning("Blood bank %s for tenant %s: no active staff hold %s.", event_id,
                           tenant_id, " / ".join(permission_slugs))
    except Exception as error:
        logger.warning("Blood bank alert failed for tenant %s (%s): %s", tenant_id, event_id,
                       type(error).__name__)

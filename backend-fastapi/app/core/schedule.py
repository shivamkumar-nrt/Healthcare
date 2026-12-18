"""Every scheduled job of the app, started by one lifespan in daemon threads and stopped on
shutdown. All of them are off under NODE_ENV=test; each keeps its own opt-out flag, and each
tick runs under a Postgres advisory lock so that only one worker acts on it."""

import logging
import os
import threading
from contextlib import asynccontextmanager

from sqlalchemy.engine import Engine

from app.core import jobs

logger = logging.getLogger("klinivate")

# One session-level advisory lock per job (the retention purge keeps its own 7_240_001).
LOCKS = {
    "blood-bank-expiry": 7_250_001, "ipd-billing": 7_250_002, "ipd-orders": 7_250_003,
    "webhook-deliveries": 7_250_004, "subscription-expiry": 7_250_005,
    "release-unpaid-bookings": 7_250_006, "sweep-unsettled-orders": 7_250_007,
    "pharmacy-daily-jobs": 7_250_008, "biomedical-daily": 7_250_009,
    "communication-reminders": 7_250_010, "user-session-cleanup": 7_250_011,
    "ipd-ai-draft-retention": 7_250_012,
}

HOUR, QUARTER_HOUR, FIVE_MINUTES, TEN_MINUTES = 3600, 900, 300, 600


def _biomedical(engine: Engine) -> None:
    if os.environ.get("BIOMEDICAL_JOB_ENABLED") == "false":
        return
    from app.modules.biomedical_tickets.service import biomedical_tickets_alerts_service as alerts
    alerts.daily_check(engine)


def job_table(engine: Engine) -> list[dict]:
    """(name, wait, run, opt-out flags, run at start) for every job."""
    from app.modules.blood_bank_expiry.service import blood_bank_expiry_scheduler_service as blood_bank
    from app.modules.communication.service import communication_reminders_service as reminders
    from app.modules.ipd_billing.service import ipd_billing_service as ipd_billing
    from app.modules.ipd_clinical.service import ipd_clinical_retention_service as retention
    from app.modules.ipd_orders.service import ipd_orders_service as ipd_orders
    from app.modules.patient_portal_payments.service import patient_portal_payments_sweeps_service as sweeps
    from app.modules.pharmacy_automation.service import pharmacy_automation_scheduler_service as pharmacy
    from app.modules.subscriptions.service import subscriptions_service as subscriptions
    from app.core import dispatch, sessions

    hourly = jobs.seconds_to_boundary(HOUR)
    quarter = jobs.seconds_to_boundary(QUARTER_HOUR)
    nightly = jobs.seconds_to_local_hour(3)  # EVERY_DAY_AT_3AM
    return [
        {"name": "blood-bank-expiry", "wait": hourly,
         "run": lambda: blood_bank.run_tick(engine), "flags": ()},
        {"name": "ipd-billing", "wait": hourly, "run": lambda: ipd_billing.sync_job(engine),
         "flags": ("IPD_BILLING_JOB_DISABLED",)},
        {"name": "ipd-orders", "wait": hourly,
         "run": lambda: ipd_orders.extend_schedules(engine),
         "flags": ("IPD_MAR_JOB_DISABLED",)},
        {"name": "webhook-deliveries", "wait": lambda: 60,
         "run": lambda: dispatch.process_due_deliveries(engine), "flags": ()},
        {"name": "subscription-expiry", "wait": lambda: 24 * 3600, "at_start": True,
         "run": lambda: subscriptions.run_daily(engine), "flags": ()},
        {"name": "release-unpaid-bookings", "wait": jobs.seconds_to_boundary(FIVE_MINUTES),
         "run": lambda: sweeps.release_unpaid_bookings(engine), "flags": ()},
        {"name": "sweep-unsettled-orders", "wait": jobs.seconds_to_boundary(TEN_MINUTES),
         "run": lambda: sweeps.sweep_unsettled_orders(engine), "flags": ()},
        {"name": "pharmacy-daily-jobs", "wait": hourly,
         "run": lambda: pharmacy.run_due_jobs(engine), "flags": ()},
        {"name": "biomedical-daily", "wait": quarter, "run": lambda: _biomedical(engine),
         "flags": ()},
        {"name": "communication-reminders", "wait": quarter,
         "run": lambda: reminders.tick(engine), "flags": ()},
        {"name": "user-session-cleanup", "wait": nightly,
         "run": lambda: sessions.purge_expired(engine), "flags": ()},
        {"name": "ipd-ai-draft-retention", "wait": nightly,
         "run": lambda: retention.purge_job(engine), "flags": ()},
    ]


def start_all(engine: Engine, stop: threading.Event) -> list[threading.Thread]:
    started = []
    for job in job_table(engine):
        if jobs.disabled(*job["flags"]):
            continue
        started.append(jobs.spawn(job["name"], stop, engine, job["wait"], job["run"],
                                  LOCKS[job["name"]], job.get("at_start", False)))
    return started


@asynccontextmanager
async def lifespan(app):
    from app.modules.ai_rag.service import ai_rag_hooks_service as hooks
    hooks.install()  # the commit hook that re-embeds master tables; a no-op without a service URL
    stop = threading.Event()
    threads = [] if jobs.disabled() else start_all(app.state.engine, stop)
    try:
        yield
    finally:
        stop.set()
        for thread in threads:
            thread.join(timeout=2)

"""The two @Cron jobs of invoice-payment-recovery.service.ts: release unpaid portal bookings
(every 5 minutes) and sweep online orders whose webhook never came (every 10 minutes)."""

import logging
import threading
from datetime import UTC, datetime, timedelta

from sqlalchemy.engine import Engine

from app.modules.billing.service import billing_service as billing
from app.modules.billing.service.billing_common_service import amount
from app.modules.patient_portal_payments.repository import patient_portal_payments_repository as repo
from app.modules.patient_portal_payments.service import patient_portal_payments_recovery_service as recovery
from app.modules.patient_portal_payments.entity.patient_portal_payments_entity import (
    EXPIRY_BATCH, IN_FLIGHT_GRACE_MINUTES, RELEASED_REASON, SWEEP_BATCH, SWEEP_WINDOW)

logger = logging.getLogger("klinivate")

# A slow tick must not overlap the next one (the `expiring` / `sweeping` flags).
_expiring = threading.Lock()
_sweeping = threading.Lock()


def decide_expired_booking(state: str, deadline: datetime, now: datetime) -> str:
    """'settle' | 'wait' | 'release' (decideExpiredBooking)."""
    if state == "paid":
        return "settle"
    if state == "processing":
        grace_ends = deadline + timedelta(minutes=IN_FLIGHT_GRACE_MINUTES)
        return "wait" if now < grace_ends else "release"
    return "release"


def _aware(value: datetime) -> datetime:
    return value if value.tzinfo else value.replace(tzinfo=UTC)


def release_unpaid_bookings(engine: Engine, now: datetime | None = None) -> int:
    """Settle the paid, wait on the in-flight, give the slot back on the rest. Returns tries."""
    now = now or datetime.now(UTC)
    if not _expiring.acquire(blocking=False):
        return 0
    try:
        with engine.connect() as conn:
            due = repo.expired_booking_invoices(conn, now, EXPIRY_BATCH)
        for invoice in due:
            try:
                _settle_or_release(engine, invoice, now)
            except Exception as error:
                logger.warning("Could not settle expired booking invoice %s: %s", invoice["id"],
                               type(error).__name__)
        return len(due)
    finally:
        _expiring.release()


def sweep_unsettled_orders(engine: Engine, now: datetime | None = None) -> int:
    """Every recent invoice with an online order that is not settled, cancelled ones included."""
    now = now or datetime.now(UTC)
    if not _sweeping.acquire(blocking=False):
        return 0
    try:
        with engine.connect() as conn:
            recent = repo.unsettled_order_invoices(conn, now - SWEEP_WINDOW, SWEEP_BATCH)
        for invoice in recent:
            try:
                recovery.reconcile(engine, str(invoice["tenantId"]), str(invoice["id"]))
            except Exception as error:
                logger.warning("Payment sweep failed for invoice %s: %s", invoice["id"],
                               type(error).__name__)
        return len(recent)
    finally:
        _sweeping.release()


def _settle_or_release(engine: Engine, invoice: dict, now: datetime) -> None:
    tenant, invoice_id = str(invoice["tenantId"]), str(invoice["id"])
    check = recovery.reconcile(engine, tenant, invoice_id)
    deadline = _aware(invoice["paymentDeadlineAt"] or now)
    if decide_expired_booking(check["state"], deadline, now) == "release":
        release_booking(engine, tenant, invoice_id, now)


def release_booking(engine: Engine, tenant: str, invoice_id: str, now: datetime) -> str | None:
    """Cancel the unpaid booking and close its invoice; returns the released appointment id."""
    released = None
    with engine.begin() as conn:
        locked = billing.row_of(conn, tenant, invoice_id, True)
        if not locked or locked["status"] not in ("pending", "partial") \
                or amount(locked["amountPaid"]) > 0:
            return None
        billing.save(conn, "patient_invoices", locked, {
            "status": "cancelled", "amountDue": billing.money(0), "paymentDeadlineAt": None})
        if locked["appointmentId"]:
            moved = repo.cancel_unpaid_appointment(
                conn, tenant, locked["appointmentId"], RELEASED_REASON, now)
            if moved:
                released = str(locked["appointmentId"])
    if released:
        logger.info("Released unpaid booking %s (invoice %s).", released, invoice_id)
        _tell(engine, tenant, released)
    return released


def _tell(engine: Engine, tenant: str, appointment_id: str) -> None:
    """The patient (a courtesy) and the front desk; the release stands without either."""
    from app.modules.appointments.service import appointments_notices_service as notices
    from app.modules.patient_portal_booking.service import patient_portal_booking_notices_service as patient_notices
    try:
        patient_notices.patient_cancelled(engine, appointment_id)
    except Exception as error:
        logger.warning("Release notice to the patient failed: %s", type(error).__name__)
    try:
        notices.released(engine, tenant, appointment_id)
    except Exception as error:
        logger.warning("Release notice to staff failed: %s", type(error).__name__)

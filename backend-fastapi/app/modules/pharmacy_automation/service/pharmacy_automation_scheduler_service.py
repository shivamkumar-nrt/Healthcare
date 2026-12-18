"""Port of pharmacy.scheduler.service.ts: the pharmacy's unattended work, one hourly tick.

Each daily job is due once the clinic-local (IST) hour has passed and it has not run today; the
run is recorded per tenant in pharmacy_job_runs so a restart never sends a digest twice.
A failing tenant never stops the others. Ported: reservation sweep, expiry-quarantine,
near-expiry-digest, refill-reminders, cold-chain-check and the scheduled custom reports.
Dues-watch and transit-watch live in dues_watch.py and transit_watch.py."""

import logging
import os
import threading
from datetime import UTC, date, datetime, timedelta
from types import SimpleNamespace

from sqlalchemy.engine import Engine

from app.core import pharmacy_notices
from app.core.pharmacy_common import insert, update
from app.modules.pharmacy_automation.repository import pharmacy_automation_repository as repo
from app.modules.pharmacy_automation.entity.pharmacy_automation_entity import HOURS
from app.modules.pharmacy_pos_desk.service.pharmacy_pos_desk_service import alert_settings

logger = logging.getLogger("klinivate")

IST_OFFSET_MINUTES = 330
RUNNABLE = ("expiry-quarantine", "near-expiry-digest", "refill-reminders", "course-nudges",
            "cold-chain-check", "stock-watch", "owner-digest", "dues-watch",
            "transit-watch")
MAX_SCHEDULES_PER_TICK = 20

_AUDIENCES = {
    "expiry": (["tenant:pharmacy.inventory:stock", "tenant:pharmacy.inventory:expiry"],
               "Review expiry", "expiry"),
    "cold-chain": (["tenant:pharmacy.inventory:stock"], "Storage locations",
                   "/pharmacy/storage-locations"),
}

_running = threading.Lock()


def local_parts(now: datetime, offset: int = IST_OFFSET_MINUTES) -> tuple[str, int]:
    shifted = now.astimezone(UTC) + timedelta(minutes=offset)
    return shifted.date().isoformat(), shifted.hour


def is_job_due(job: str, hour: int, today: str, last_run_on: str | None) -> bool:
    return last_run_on != today and hour >= HOURS[job]


def is_job_enabled(job: str, settings: dict) -> bool:
    key = {"near-expiry-digest": "nearExpiry", "cold-chain-check": "coldChain",
           "stock-watch": "stockWatch", "owner-digest": "ownerDigest"}.get(job)
    if job == "dues-watch":
        return settings["customerDues"]["enabled"] or settings["supplierDues"]["enabled"]
    key = "transitOverdue" if job == "transit-watch" else key
    return settings[key]["enabled"] if key else True


# ------------------------------------------------------------------ the tick

def run_due_jobs(engine: Engine, now: datetime | None = None) -> None:
    """@Cron(EVERY_HOUR) 'pharmacy-daily-jobs'. PHARMACY_SCHEDULER_ENABLED=false skips it."""
    if os.environ.get("PHARMACY_SCHEDULER_ENABLED") == "false":
        logger.warning("Pharmacy job tick skipped - PHARMACY_SCHEDULER_ENABLED=false.")
        return
    if not _running.acquire(blocking=False):
        logger.warning("Pharmacy job tick skipped - previous tick still running.")
        return
    try:
        now = now or datetime.now(UTC)
        today, hour = local_parts(now)
        with engine.connect() as conn:
            tenants = [str(r["id"]) for r in repo.tenant_ids(conn)]
        for tenant in tenants:
            # Lapsed holds are swept every tick, not once a day.
            try:
                swept = expire_due_reservations(engine, tenant, now)
                if swept:
                    logger.info("Released %s lapsed pharmacy reservation(s) for tenant %s.",
                                swept, tenant)
            except Exception as error:
                logger.warning("Pharmacy reservation sweep failed for tenant %s: %s", tenant,
                               type(error).__name__)
            _run_tenant(engine, tenant, today, hour, now)
        try:
            run_due_reports(engine, now)
        except Exception as error:
            logger.warning("Scheduled report sweep failed: %s", type(error).__name__)
    finally:
        _running.release()


def _run_tenant(engine: Engine, tenant: str, today: str, hour: int, now: datetime) -> None:
    settings = None
    for job in RUNNABLE:
        with engine.connect() as conn:
            last = repo.last_run_on(conn, tenant, job)
        last_on = str(last["lastRunOn"])[:10] if last and last["lastRunOn"] else None
        if not is_job_due(job, hour, today, last_on):
            continue
        if settings is None:
            settings = load_alert_settings(engine, tenant)
        if not is_job_enabled(job, settings):
            record_run(engine, tenant, job, today, True, "Switched off in alert settings.", 0)
            continue
        try:
            note, affected = run_job(engine, job, tenant, today, now)
            record_run(engine, tenant, job, today, True, note, affected)
        except Exception as error:
            reason = str(error) or type(error).__name__
            logger.warning("Pharmacy job %s failed for tenant %s: %s", job, tenant,
                           type(error).__name__)
            # Still stamped with today's date, so a job that throws never retries all day.
            record_run(engine, tenant, job, today, False, reason, 0)


def _extra_jobs(engine: Engine, tenant: str, today: str) -> dict:
    from app.modules.pharmacy_automation.service import pharmacy_automation_course_nudges_service as course_nudges
    from app.modules.pharmacy_automation.service import pharmacy_automation_owner_digest_service as owner_digest
    from app.modules.pharmacy_automation.service import pharmacy_automation_stock_watch_service as stock_watch
    return {"course-nudges": lambda: course_nudges.run_course_nudges(engine, tenant, today),
            "stock-watch": lambda: stock_watch.run_stock_watch(engine, tenant, today),
            "owner-digest": lambda: owner_digest.run_owner_digest(engine, tenant, today)}


def run_job(engine: Engine, job: str, tenant: str, today: str, now: datetime):
    return {"expiry-quarantine": lambda: run_expiry_quarantine(engine, tenant),
            "near-expiry-digest": lambda: run_near_expiry_digest(engine, tenant, today),
            "refill-reminders": lambda: run_refill_reminders(engine, tenant, today),
            "cold-chain-check": lambda: run_cold_chain_check(engine, tenant),
            "dues-watch": lambda: _watch(engine, "dues", tenant, today, now),
            "transit-watch": lambda: _watch(engine, "transit", tenant, today, now),
            **_extra_jobs(engine, tenant, today)}[job]()


def _watch(engine: Engine, which: str, tenant: str, today: str, now: datetime):
    from app.modules.pharmacy_automation.service import pharmacy_automation_dues_watch_service as dues_watch
    from app.modules.pharmacy_automation.service import pharmacy_automation_transit_watch_service as transit_watch
    settings = load_alert_settings(engine, tenant)
    if which == "dues":
        return dues_watch.run_dues_watch(engine, tenant, today, settings)
    return transit_watch.run_transit_watch(engine, tenant, today, settings, now)


def load_alert_settings(engine: Engine, tenant: str) -> dict:
    """Never throws: an unreadable settings row falls back to the defaults."""
    try:
        with engine.connect() as conn:
            row = repo.alert_settings_row(conn, tenant)
        return alert_settings(row["alertSettings"] if row else None)
    except Exception as error:
        logger.warning("Pharmacy alert settings unreadable for tenant %s; using defaults: %s",
                       tenant, type(error).__name__)
        return alert_settings(None)


def record_run(engine: Engine, tenant: str, job: str, on: str, succeeded: bool, note: str,
               affected: int) -> None:
    values = {"lastRunOn": on, "lastRunSucceeded": succeeded, "lastRunNote": note[:500],
              "lastRunAffected": affected}
    with engine.begin() as conn:
        existing = repo.find_job_run(conn, tenant, job)
        if existing:
            update(conn, "pharmacy_job_runs", existing, values)
        else:
            insert(conn, "pharmacy_job_runs", {"tenantId": tenant, "job": job, **values})


# ------------------------------------------------------------------ reservations

def expire_due_reservations(engine: Engine, tenant: str, now: datetime) -> int:
    """Holds past their expiry are Expired and their payment links closed."""
    with engine.begin() as conn:
        due = repo.due_reservations(conn, tenant, now)
        for row in due:
            update(conn, "pharmacy_stock_reservations", row, {
                "status": "Expired", "releasedAt": now.astimezone(UTC).replace(tzinfo=None),
                "releaseReason": (
                    "Hold lapsed before collection; payment is still with the pharmacy and"
                    " needs settling." if row["paymentStatus"] == "paid"
                    else "Hold lapsed before collection.")})
            repo.supersede_payment_links(conn, tenant, str(row["id"]))
        return len(due)


# ------------------------------------------------------------------ the jobs

def _staff_notify(engine: Engine, tenant: str, event: str, title: str, message: str,
                  entity_id: str, audience: str) -> None:
    """In-app + email to whoever holds the screen's permission; never fails the job."""
    from app.modules.notifications.service import notifications_notices_service as notices
    slugs, label, url = _AUDIENCES[audience]
    url = f"/pharmacy/alerts?type={url}" if audience == "expiry" else url
    try:
        result = notices.pharmacy_alert(
            engine, tenant, event, title=title, message=message,
            entity_type="pharmacy_daily_digest", entity_id=f"{entity_id}:{audience}",
            action_url=url, action_label=label, permission_slugs=slugs)
        if result["recipients"] == 0:
            logger.warning("Pharmacy %s for tenant %s: no active staff hold %s.", event, tenant,
                           " / ".join(slugs))
    except Exception as error:
        logger.warning("Pharmacy staff notification failed for tenant %s (%s): %s", tenant,
                       event, type(error).__name__)
    from app.modules.pharmacy_automation.service import pharmacy_automation_digests_service as digests
    digests.webhook_leg(engine, tenant, event, title, message, entity_id)


def run_expiry_quarantine(engine: Engine, tenant: str):
    """Expired stock leaves the sellable balance without anybody asking."""
    # Like quarantine_run; the activity-log row is written under the system actor.
    from app.core import pharmacy_stock as stock
    today = datetime.now(UTC).date().isoformat()
    with engine.begin() as conn:
        expired = repo.expired_active_batches(conn, tenant, today)
        for batch in expired:
            update(conn, "pharmacy_medicine_batches", batch, {
                "status": "Quarantined",
                "notes": " | ".join(filter(None, [
                    batch["notes"], f"Auto-quarantined on {today} (expired)"]))})
            stock.sync_mirror(conn, tenant, batch["medicineId"])
        if expired:
            from app.modules.pharmacy_automation.service.pharmacy_automation_service import log_system
            log_system(conn, tenant, "UPDATE", "pharmacy_expiry_quarantine", tenant,
                       {"quarantined": len(expired), "on": today})
    result = {"quarantined": len(expired)}
    if result["quarantined"] > 0:
        _staff_notify(
            engine, tenant, "pharmacy_expired",
            f"Expired stock quarantined: {result['quarantined']} batch(es)",
            f"{result['quarantined']} batch(es) passed their expiry date and have been taken out"
            " of sellable stock. They are still physically on the shelf until somebody removes"
            " them.", f"{tenant}:expiry-quarantine", "expiry")
    return f"Quarantined {result['quarantined']} expired batch(es).", result["quarantined"]


_BUCKETS = ((30, "Within 30 days"), (60, "Within 60 days"), (90, "Within 90 days"),
            (180, "Within 180 days"))


def build_near_expiry_digest(rows: list, as_of: str) -> dict:
    buckets = [{"label": label, "days": days, "itemCount": 0, "stockValue": 0.0}
               for days, label in _BUCKETS]
    eligible = []
    for row in rows:
        days = (date.fromisoformat(str(row["expiryDate"])[:10]) - date.fromisoformat(as_of)).days
        if 0 <= days <= 180 and row["stockQty"] > 0:
            eligible.append((days, row))
            bucket = next(b for b in buckets if days <= b["days"])
            bucket["itemCount"] += 1
            bucket["stockValue"] += row["stockValue"]
    headline = sorted((r for _, r in eligible),
                      key=lambda r: (str(r["expiryDate"])[:10], -r["stockValue"]))[:5]
    return {"asOf": as_of, "buckets": buckets, "totalItems": len(eligible),
            "totalValue": sum(r["stockValue"] for _, r in eligible), "headline": headline}


def run_near_expiry_digest(engine: Engine, tenant: str, today: str):
    horizon = (date.fromisoformat(today) + timedelta(days=180)).isoformat()
    with engine.connect() as conn:
        batches = repo.near_expiry_batches(conn, tenant, today, horizon)
    rows = [{"medicineName": b["medicineName"] or "Unknown item", "batchNo": b["batchNo"],
             "expiryDate": str(b["expiryDate"])[:10], "stockQty": float(b["stockQty"] or 0),
             "stockValue": float(b["stockQty"] or 0) * float(b["purchasePrice"] or 0)}
            for b in batches]
    digest = build_near_expiry_digest(rows, today)
    if digest["totalItems"] <= 0:
        return "Nothing near expiry — digest suppressed.", 0
    lines = [f"Near-expiry stock as of {digest['asOf']}"]
    lines += [f"{b['label']}: {b['itemCount']} batch(es), ₹{pharmacy_notices.en_in(b['stockValue'])}"
              for b in digest["buckets"] if b["itemCount"] > 0]
    lines += ["", "Soonest:"]
    for r in digest["headline"]:
        batch = f"({r['batchNo']})" if r["batchNo"] else ""
        lines.append(f"• {r['medicineName']} {batch} — {r['expiryDate']},"
                     f" {pharmacy_notices.en_in(r['stockQty'])} left")
    _staff_notify(engine, tenant, "pharmacy_near_expiry",
                  f"Near-expiry: {digest['totalItems']} batch(es) at risk", "\n".join(lines),
                  f"{tenant}:{today}", "expiry")
    return f"Digest sent for {digest['totalItems']} batch(es).", digest["totalItems"]


def run_cold_chain_check(engine: Engine, tenant: str):
    """Fridges nobody has read: pushed rather than left as a report."""
    from app.modules.pharmacy_core2_coldchain.service import pharmacy_core2_coldchain_service as cold_chain
    with engine.connect() as conn:
        gaps = cold_chain.gaps(conn, tenant)
    if not gaps:
        return "Every monitored location was read recently.", 0
    message = "\n".join(["These locations have a temperature band and no recent reading:",
                         *[f"• {g['message']}" for g in gaps]])
    _staff_notify(engine, tenant, "pharmacy_expired",
                  f"Temperature register: {len(gaps)} location(s) not read", message,
                  f"{tenant}:cold-chain", "cold-chain")
    return f"{len(gaps)} location(s) missing a reading.", len(gaps)


# ------------------------------------------------------------------ refill reminders

def build_refill_reminder_message(patient_name, medicine_name, run_out_date, clinic_name,
                                  language=None, confirm_url=None) -> tuple[str, str]:
    """buildRefillReminderMessage: the one-tap link, or a request to reply when there is none."""
    link = (confirm_url or "").strip() or None
    if str(language or "en").strip().lower().startswith("hi"):
        return (f"रीफ़िल याद दिलाना — {medicine_name}", "\n".join([
            f"नमस्ते {patient_name},",
            f"आपकी दवा {medicine_name} {run_out_date} को ख़त्म होने वाली है।",
            f"रीफ़िल तैयार रखने के लिए यहाँ टैप करें: {link}" if link else
            f"{clinic_name} की फ़ार्मेसी से रीफ़िल लेने के लिए इसी संदेश का उत्तर दें।"]))
    return (f"Refill reminder — {medicine_name}", "\n".join([
        f"Hello {patient_name},",
        f"Your {medicine_name} is due to run out on {run_out_date}.",
        f"Tap here and {clinic_name} pharmacy will have it ready: {link}" if link else
        f"Reply to this message to have {clinic_name} pharmacy refill it."]))


def run_refill_reminders(engine: Engine, tenant: str, today: str):
    from app.modules.pharmacy_worklists.service.pharmacy_worklists_service import refill_worklist
    with engine.connect() as conn:
        due = refill_worklist(conn, tenant, {"asOf": today})["due"]
    sent = 0
    for row in due:
        if not row["patientId"] or not row["runOutDate"]:
            continue
        if send_refill_reminder(engine, tenant, row["patientId"],
                                row["medicineName"] or "your medicine", row["runOutDate"],
                                row.get("prescriptionId"), row.get("consultationId")):
            sent += 1
    return f"{sent} of {len(due)} due refill(s) reminded.", sent


def send_refill_reminder(engine: Engine, tenant: str, patient_id: str, medicine: str,
                         run_out: str, prescription_id=None, consultation_id=None) -> bool:
    """Consent-gated like the invoice; True when a message actually went out."""
    from app.core import pharmacy_pos_price as price
    from app.modules.pharmacy_automation.service import pharmacy_automation_refill_link_service as refill_link
    from app.modules.pharmacy_pos_invoice.service.pharmacy_pos_invoice_send_service import plan
    body = f"Refill reminder for {medicine}, run-out {run_out}."
    with engine.connect() as conn:
        patient = repo.find_patient(conn, patient_id)
        if not patient:
            return False
        # One reminder per medicine per run-out: the next dispense gives a new run-out date.
        if prescription_id and repo.pending_reorder_exists(conn, tenant, prescription_id):
            return False
        if repo.refill_message_sent(conn, tenant, patient_id, body):
            return False
        if refill_link.already_linked(conn, tenant, patient_id, medicine, run_out):
            return False
        profile = price.gst_profile(conn, tenant) or {}
    clinic = profile.get("tradeName") or profile.get("legalName") or "the clinic"
    language = patient.get("preferredLanguage")
    name = patient["fullName"] or "there"
    confirm_url = refill_link.issue_confirm_link(engine, tenant, patient_id, medicine, run_out,
                                                 prescription_id, consultation_id)
    title, message = build_refill_reminder_message(name, medicine, run_out, clinic, language,
                                                   confirm_url)
    with engine.connect() as conn:
        custom = refill_link.custom_message(conn, tenant, language, {
            "patientName": name, "medicineName": medicine, "runOutDate": run_out,
            "clinicName": clinic})
    if custom:
        title, message = custom[0], f"{custom[1]}\n{confirm_url}" if confirm_url else custom[1]
    candidates, _ = plan(True, patient["phone"], patient["email"],
                         bool(patient.get("whatsappConsent")), patient.get("preferredChannel"),
                         None)
    for channel, address in candidates:
        status = pharmacy_notices.deliver(
            engine, tenant, "pharmacy_refill_reminder", channel, address, title, message,
            template_key="refill_reminder", log_type="prescription", log_id=prescription_id,
            patient_id=patient["id"], entity_type="pharmacy_refill_reminder",
            entity_id=f"{patient_id}:{run_out}", source="pharmacy", summary=title)
        if status == "SENT":
            pharmacy_notices.log_patient_message(engine, tenant, patient["id"], channel, title,
                                                 body, "pharmacy_refill_reminder")
            return True
    pharmacy_notices.escalate_to_call_list(
        engine, tenant, patient["fullName"], patient["phone"], "Pharmacy refill due",
        f"{medicine} runs out on {run_out}; no message could be delivered.")
    return False


# ------------------------------------------------------------------ scheduled custom reports

def run_due_reports(engine: Engine, now: datetime) -> int:
    """PharmacyReportSchedulerService.runDue: claim each due schedule by compare-and-set."""
    from app.modules.pharmacy_report_builder.service import pharmacy_report_builder_service as service
    from app.modules.pharmacy_report_builder.service import pharmacy_report_builder_scheduling_service as scheduling
    with engine.connect() as conn:
        due = repo.due_report_schedules(conn, now, MAX_SCHEDULES_PER_TICK)
    request = SimpleNamespace(app=SimpleNamespace(state=SimpleNamespace(engine=engine)),
                              headers={})
    claimed = 0
    for schedule in due:
        timing = {"frequency": schedule["frequency"], "hour": schedule["hour"],
                  "dayOfWeek": schedule["dayOfWeek"], "dayOfMonth": schedule["dayOfMonth"]}
        following = scheduling.next_run_at(timing, now)
        with engine.begin() as conn:
            won = repo.claim_report_schedule(conn, following, str(schedule["id"]),
                                             str(schedule["tenantId"]), schedule["nextRunAt"])
        if not won:
            continue
        claimed += 1
        try:
            service.execute_schedule(request, schedule, "schedule", now)
        except Exception as error:
            logger.warning("Scheduled report %s crashed: %s", schedule["id"],
                           type(error).__name__)
    return claimed

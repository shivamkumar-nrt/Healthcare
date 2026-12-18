"""Port of communication-reminder.service.ts and communication-reminder.rules.ts: the
automatic patient messages (booking, follow-up and pending-bill reminders), every 15 minutes."""

import logging
import os
import threading
from datetime import UTC, date, datetime, timedelta

from sqlalchemy.engine import Engine

from app.modules.communication.repository import communication_reminders_repository as repo
from app.modules.communication.service import communication_sending_service as sending
from app.core.pharmacy_notices import en_in
from app.modules.communication.entity.communication_entity import BATCH_LIMIT  # noqa: F401

logger = logging.getLogger("klinivate")

IST_OFFSET_MINUTES = 330
QUIET_START, QUIET_END = 21, 7  # no patient is messaged between 21:00 and 07:00 IST
DUE_START, DUE_END = 10, 18  # pending-bill reminders only go out in office hours

SOURCE = "communication_reminders"

_running = threading.Lock()


# ------------------------------------------------------------------ the rules

def to_ist_parts(now: datetime) -> dict:
    shifted = now.astimezone(UTC) + timedelta(minutes=IST_OFFSET_MINUTES)
    return {"date": shifted.date().isoformat(), "hour": shifted.hour,
            "minutesOfDay": shifted.hour * 60 + shifted.minute}


def is_quiet_hour(hour: int) -> bool:
    return hour >= QUIET_START or hour < QUIET_END


def is_due_reminder_hour(hour: int) -> bool:
    return DUE_START <= hour < DUE_END


def appointment_reminder_key(minutes_until_start: float, minutes_since_booked: float):
    """'2h' within 2.5 hours, '24h' within a day; a just-made booking waits a few hours."""
    if minutes_until_start <= 0:
        return None
    if minutes_until_start <= 150:
        return "2h" if minutes_since_booked >= 120 else None
    if minutes_until_start <= 24 * 60 + 15:
        return "24h" if minutes_since_booked >= 180 else None
    return None


def reminder_window_text(appointment_date: str, today_ist: str) -> str:
    return "today" if appointment_date == today_ist else "tomorrow"


def due_reminder_key(days_outstanding: float):
    """Three at most, a week apart, from three days after the bill; older bills are left."""
    if days_outstanding < 3 or days_outstanding > 30:
        return None
    return f"due-{min(3, int((days_outstanding - 3) // 7) + 1)}"


# ------------------------------------------------------------------ message wording

_DAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def format_message_date(value) -> str:
    """toLocaleDateString('en-IN', short weekday, day, short month, year)."""
    if not value:
        return ""
    try:
        day = value if isinstance(value, date) else date.fromisoformat(str(value)[:10])
    except ValueError:
        return str(value)
    if isinstance(day, datetime):
        day = day.date()
    return f"{_DAYS[day.weekday()]}, {day.day} {_MONTHS[day.month - 1]} {day.year}"


def format_message_time(value) -> str:
    text_ = str(value or "").strip()
    if len(text_) < 4 or ":" not in text_:
        return text_
    try:
        hours, minutes = int(text_.split(":")[0]), text_.split(":")[1][:2]
    except ValueError:
        return text_
    return f"{hours % 12 or 12}:{minutes} {'PM' if hours >= 12 else 'AM'}"


def format_message_money(amount, currency="INR") -> str:
    code = (currency or "INR").upper()
    return f"{'₹' if code == 'INR' else code + ' '}{en_in(round(float(amount), 2))}"


# ------------------------------------------------------------------ the tick

def tick(engine: Engine, now: datetime | None = None) -> dict:
    """The 15-minute job. COMMUNICATION_REMINDERS_ENABLED=false keeps a laptop from messaging."""
    if os.environ.get("COMMUNICATION_REMINDERS_ENABLED") == "false":
        return {"appointments": 0, "dues": 0}
    if not _running.acquire(blocking=False):
        logger.warning("Reminder tick skipped - previous tick still running.")
        return {"appointments": 0, "dues": 0}
    sent = {"appointments": 0, "dues": 0}
    try:
        ist = to_ist_parts(now or datetime.now(UTC))
        if is_quiet_hour(ist["hour"]):
            return sent
        sent["appointments"] = send_appointment_reminders(engine, ist["date"])
        if is_due_reminder_hour(ist["hour"]):
            sent["dues"] = send_due_reminders(engine)
    except Exception as error:
        logger.error("Reminder tick failed: %s", type(error).__name__)
    finally:
        _running.release()
    return sent


def send_appointment_reminders(engine: Engine, today_ist: str) -> int:
    # Appointment date + start time are IST wall-clock; createdAt is UTC wall-clock.
    with engine.connect() as conn:
        rows = repo.due_appointments(conn)
    sent = 0
    for row in rows:
        key = appointment_reminder_key(float(row["minutesUntilStart"]),
                                       float(row["minutesSinceBooked"]))
        if not key:
            continue
        event = "follow_up_due" if row["isFollowUp"] else "appointment_reminder"
        if not _claim(engine, row["tenantId"], event, "appointment", row["id"], key):
            continue
        try:
            if send_appointment_reminder(engine, row["id"], event, reminder_window_text(
                    row["appointmentDate"], today_ist)):
                sent += 1
        except Exception as error:
            logger.warning("Reminder %s for appointment %s failed: %s", key, row["id"],
                           type(error).__name__)
    return sent


def send_due_reminders(engine: Engine) -> int:
    with engine.connect() as conn:
        rows = repo.due_invoices(conn)
    sent = 0
    for row in rows:
        days = int(row["daysOutstanding"])
        key = due_reminder_key(days)
        if not key:
            continue
        if not _claim(engine, row["tenantId"], "payment_due_reminder", "patient_invoice",
                      row["id"], key):
            continue
        try:
            if send_payment_due_reminder(engine, row["id"], days):
                sent += 1
        except Exception as error:
            logger.warning("Pending bill reminder %s for invoice %s failed: %s", key, row["id"],
                           type(error).__name__)
    return sent


def _claim(engine: Engine, tenant: str, event: str, entity_type: str, entity_id: str,
           key: str) -> bool:
    """True when this call claimed the reminder; False when it was already sent."""
    with engine.begin() as conn:
        return repo.claim(conn, tenant, event, entity_type, entity_id, key)


# ------------------------------------------------------------------ the patient messages

def send_appointment_reminder(engine: Engine, appointment_id: str, event: str,
                              window: str) -> bool:
    """PatientCommunicationsService.sendAppointmentReminder: in-app, then the clinic's channels."""
    from app.modules.patient_portal_booking.service import patient_portal_booking_notices_service as notices
    facts = notices._facts(engine, appointment_id)
    if not facts:
        return False
    kind = "follow-up" if event == "follow_up_due" else "appointment"
    title = f"{facts['clinic']} {kind} reminder"
    message = (f"Reminder: your {kind} with {facts['doctorName']} is {window},"
               f" {format_message_date(facts['day'])} at {format_message_time(facts['start'])}.")
    notices._in_app(engine, facts, appointment_id, title, message, "info",
                    f"patient_{event}")
    date_text = format_message_date(facts["day"])
    time_text = format_message_time(facts["start"])
    sending.send_for_event(
        engine, facts["tenant"], event, title, message, email=facts["email"],
        phone=facts["phone"],
        values={"patientName": facts["name"] or "Patient", "clinicName": facts["clinic"],
                "doctorName": facts["doctorName"], "appointmentDate": date_text,
                "appointmentTime": time_text,
                "visitMode": "Video" if facts["visitType"] == "Teleconsultation" else "In-Person",
                "appointmentStatus": "Upcoming", "branchName": facts.get("branchName"),
                "reminderWindow": window},
        entity_type="appointment", entity_id=appointment_id, source=SOURCE)
    return True


def send_payment_due_reminder(engine: Engine, invoice_id: str, days: int) -> bool:
    """False when there is nothing (left) to remind about, so the claim is kept but not counted."""
    from app.modules.billing.service import billing_notices_service as notices
    context = notices._context(engine, invoice_id)
    if not context or context["due"] <= 0:
        return False
    title = f"{context['clinic']} pending bill"
    amount_due = format_message_money(context["due"], context["currency"])
    message = (f"A reminder that {amount_due}"
               f" is pending on bill {context['number']} dated"
               f" {format_message_date(context['date'])}.")
    notices.upsert_patient(engine, context["patient"], context["tenant"], title=title,
                           message=message, kind="warning",
                           entity_type="patient_payment_due_reminder", entity_id=invoice_id,
                           url=f"/invoices/{invoice_id}")
    sending.send_for_event(
        engine, context["tenant"], "payment_due_reminder", title, message,
        email=context["email"], phone=context.get("phone"),
        values={"patientName": context["name"], "clinicName": context["clinic"],
                "invoiceNumber": context["number"],
                "invoiceDate": format_message_date(context["date"]),
                "totalAmount": format_message_money(context.get("total", 0), context["currency"]),
                "amountDue": amount_due, "daysOutstanding": str(days)},
        entity_type="patient_invoice", entity_id=invoice_id, source=SOURCE)
    return True

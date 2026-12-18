"""What the patient and the clinic hear when the patient books, moves or cancels online."""

import logging
import threading

from sqlalchemy.engine import Engine

from app.core import mail, staff_notice, staff_notify
from app.modules.appointments.service.appointments_notices_service import staff_name, when
from app.modules.communication.service import communication_sending_service as sending
from app.modules.patient_portal_booking.repository import patient_portal_booking_notices_repository as repo
from app.modules.patient_portal_booking.entity.patient_portal_booking_entity import FRONT_DESK
from app.modules.patient_portal_notifications.service.patient_portal_notifications_service import _publish

logger = logging.getLogger("klinivate")


def _facts(engine: Engine, appointment_id: str) -> dict | None:
    with engine.connect() as conn:
        row = repo.facts_row(conn, appointment_id)
    if not row:
        return None
    named = staff_name({"email": row["doctorEmail"],
                        "profile": {"firstName": row["firstName"], "lastName": row["lastName"]}})
    return {**row, "clinic": row["clinic"] or "Clinic",
            "doctorName": "Doctor" if named == "the doctor" else named,
            "staffDoctor": named}


def _in_app(engine: Engine, facts: dict, appointment_id: str, title: str, message: str,
            kind: str, entity_type: str) -> None:
    """createOrUpdateNotification: one row per patient and record."""
    values = {"patient": facts["patient"], "tenant": facts["tenant"], "title": title,
              "message": message, "kind": kind, "type": entity_type, "entity": appointment_id,
              "url": f"/appointments/{appointment_id}"}
    with engine.begin() as conn:
        found = repo.find_notification(conn, values)
        if found:
            repo.update_notification(conn, {**values, "id": found})
            saved = found
        else:
            saved = repo.insert_notification(conn, values)
    _publish(facts["patient"], "updated" if found else "created", facts["tenant"], saved)


def _mail(engine: Engine, facts: dict, to: str, recipient: str, heading: str, intro: str,
          status: str) -> None:
    """NestJS queues these; a failure is only logged."""
    context = {
        "recipientName": recipient[:160], "emailTitle": heading, "emailIntro": intro,
        "patientName": (facts["name"] or "Patient")[:160], "clinicName": facts["clinic"][:160],
        "doctorName": facts["doctorName"][:160], "appointmentDate": facts["day"],
        "appointmentTime": facts["start"],
        "visitMode": "Video" if facts["visitType"] == "Teleconsultation" else "In-Person",
        "bookingStatus": status}

    def run():
        try:
            mail.send_template(engine, to, "appointment_notification", context)
        except Exception as error:
            logger.warning("Appointment mail failed: %s", type(error).__name__)

    threading.Thread(target=run, daemon=True).start()


def _tell_patient(engine, facts, appointment_id, *, title, message, kind, entity_type,
                  event) -> None:
    _in_app(engine, facts, appointment_id, title, message, kind, entity_type)
    staff_notice.send_for_event(engine, facts["tenant"], event, title, message, facts["email"],
                                facts["phone"])


def patient_booked(engine: Engine, appointment_id: str) -> None:
    facts = _facts(engine, appointment_id)
    if not facts:
        return
    _tell_patient(
        engine, facts, appointment_id, title=f"{facts['clinic']} booking confirmed",
        message=f"Your appointment with {facts['doctorName']} on {facts['day']} at"
                f" {facts['start']} is confirmed.",
        kind="success", entity_type="patient_appointment_created", event="booking_confirmation")
    if facts["doctorEmail"]:
        _mail(engine, facts, facts["doctorEmail"], facts["doctorName"], "New Appointment Booked",
              "a new appointment has been booked for you.", "Confirmed")
    if facts["email"]:
        _mail(engine, facts, facts["email"], facts["name"] or "Patient", "Appointment Confirmed",
              "your appointment has been confirmed.", "Confirmed")


def _update_mail(engine, facts, status: str) -> None:
    if facts["email"]:
        _mail(engine, facts, facts["email"], facts["name"] or "Patient", "Appointment Update",
              "your appointment details have been updated.", status)


def patient_moved(engine: Engine, appointment_id: str) -> None:
    facts = _facts(engine, appointment_id)
    if not facts:
        return
    _tell_patient(
        engine, facts, appointment_id, title=f"{facts['clinic']} appointment rescheduled",
        message=f"Your appointment with {facts['doctorName']} has been moved to {facts['day']}"
                f" at {facts['start']}.",
        kind="info", entity_type="patient_appointment_rescheduled",
        event="appointment_rescheduled")
    _update_mail(engine, facts, "Rescheduled")


def send_appointment_status_update(engine: Engine, appointment_id: str,
                                   status: str = "Cancelled") -> None:
    """PatientCommunicationsService.sendAppointmentStatusUpdate for a cancellation: the
    portal notice, the clinic's channels worded by its template, and the status e-mail."""
    from app.modules.communication.service.communication_reminders_service import format_message_date, format_message_time
    facts = _facts(engine, appointment_id)
    if not facts:
        return
    title = f"{facts['clinic']} appointment {status.lower()}"
    message = (f"Your appointment with {facts['doctorName']} on {facts['day']} at"
               f" {facts['start']} is now {status}.")
    _in_app(engine, facts, appointment_id, title, message,
            "warning" if status == "Cancelled" else "info",
            f"patient_appointment_status_{status.lower()}")
    visit = f"*Consultation \u2014 {facts['doctorName']}*\n\U0001F5D3 " \
            f"{format_message_date(facts['day'])} \u2022 {format_message_time(facts['start'])}"
    sending.send_for_event(
        engine, facts["tenant"], f"appointment_{status.lower()}", title, message,
        email=facts["email"], phone=facts["phone"],
        values={"patientName": facts["name"] or "Patient", "clinicName": facts["clinic"],
                "doctorName": facts["doctorName"], "appointmentDate": format_message_date(facts["day"]),
                "appointmentTime": format_message_time(facts["start"]),
                "visitMode": "Video" if facts["visitType"] == "Teleconsultation" else "In-Person",
                "appointmentStatus": status, "branchName": None, "visitDetails": visit},
        entity_type="appointment", entity_id=appointment_id)
    _update_mail(engine, facts, status)


def patient_cancelled(engine: Engine, appointment_id: str) -> None:
    send_appointment_status_update(engine, appointment_id, "Cancelled")


def _staff(engine, facts, appointment_id, event, entity_type, title, message,
           kind="info") -> None:
    staff_notify.notify_staff(
        engine, facts["tenant"], event, title=title, message=message, entity_type=entity_type,
        entity_id=appointment_id, user_ids=[facts["doctor"]], permission_slugs=FRONT_DESK,
        broadcast_excludes_doctors=True, branch_id=facts["branch"],
        action_label="View appointment",
        action_url=f"/opd/appointments?appointmentId={appointment_id}", kind=kind)


def staff_booked(engine: Engine, appointment_id: str) -> None:
    facts = _facts(engine, appointment_id)
    if not facts:
        return
    _staff(engine, facts, appointment_id, "staff_appointment_booked", "appointment_booked",
           "New online appointment booking",
           f"{(facts['name'] or '').strip() or 'A patient'} booked an appointment online with"
           f" {facts['staffDoctor']} on {when(facts['day'], facts['start'])}.")


def staff_moved(engine: Engine, appointment_id: str, previous: dict) -> None:
    facts = _facts(engine, appointment_id)
    if not facts:
        return
    now = when(facts["day"], facts["start"])
    before = when(previous["day"], previous["start"])
    name, doctor = (facts["name"] or "").strip() or "A patient", facts["staffDoctor"]
    message = (f"{name}'s appointment was moved by the patient from {before} to {now} with"
               f" {doctor}." if before != now else
               f"{name}'s appointment on {now} is now with {doctor}.")
    _staff(engine, facts, appointment_id, "staff_appointment_changed", "appointment_changed",
           "Appointment rescheduled", message)


def staff_cancelled(engine: Engine, appointment_id: str) -> None:
    facts = _facts(engine, appointment_id)
    if not facts:
        return
    _staff(engine, facts, appointment_id, "staff_appointment_changed", "appointment_changed",
           "Appointment cancelled",
           f"{(facts['name'] or '').strip() or 'A patient'} cancelled their appointment with"
           f" {facts['staffDoctor']} on {when(facts['day'], facts['start'])}.", "warning")

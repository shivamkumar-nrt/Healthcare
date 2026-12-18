"""appointment-staff-notices.ts: what the staff are told when a booking moves."""

from sqlalchemy.engine import Engine

from app.core import staff_notify
from app.modules.appointments.repository import appointments_repository as db
from app.modules.appointments.repository import appointments_notices_repository as repo

_CHECKOUT = ["tenant:finance.billing:invoice", "tenant:finance.billing:payment"]
_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def when(day: str | None, start: str | None = None) -> str:
    text = day or ""
    if len(text) >= 10:
        text = f"{int(text[8:10])} {_MONTHS[int(text[5:7]) - 1]} {text[:4]}"
    return ", ".join(filter(None, (text, (start or "")[:5])))


def staff_name(user: dict | None) -> str:
    profile = (user or {}).get("profile") or {}
    name = f"{(profile.get('firstName') or '').strip()} " \
           f"{(profile.get('lastName') or '').strip()}".strip()
    return name or ((user or {}).get("email") or "").strip() or "the doctor"


def _facts(engine: Engine, tenant_id: str, appointment_id: str) -> dict | None:
    with engine.connect() as conn:
        row = repo.appointment_facts(conn, tenant_id, appointment_id)
        if not row:
            return None
        patient = db.keyed(conn, "patients", [row["patientId"]]).get(row["patientId"])
        doctor = db.users(conn, [row["doctorId"]]).get(row["doctorId"])
    return {**row, "doctorName": staff_name(doctor),
            "patientName": ((patient or {}).get("fullName") or "").strip() or "A patient"}


def _send(engine, tenant_id, event, appointment_id, *, entity_type, title, message, actor,
          label="View appointment", kind="info", **recipients) -> None:
    staff_notify.notify_staff(
        engine, tenant_id, event, title=title, message=message, entity_type=entity_type,
        entity_id=appointment_id, actor_user_id=actor, action_label=label,
        action_url=f"/opd/appointments?appointmentId={appointment_id}", kind=kind, **recipients)


def booked(engine: Engine, tenant_id: str, appointment_id: str, actor: str) -> None:
    facts = _facts(engine, tenant_id, appointment_id)
    if not facts:
        return
    _send(engine, tenant_id, "staff_appointment_booked", appointment_id,
          entity_type="appointment_booked", title="New appointment", actor=actor,
          message=f"{facts['patientName']} is booked with {facts['doctorName']} on"
                  f" {when(facts['appointmentDate'], facts['startTime'])}.",
          user_ids=[facts["doctorId"]], branch_id=facts["branchId"])


def changed(engine: Engine, tenant_id: str, appointment_id: str, kind: str, actor: str,
            previous: dict | None = None, reason: str | None = None) -> None:
    facts = _facts(engine, tenant_id, appointment_id)
    if not facts:
        return
    now = when(facts["appointmentDate"], facts["startTime"])
    before = when(previous["appointmentDate"], previous["startTime"]) if previous else now
    patient, doctor = facts["patientName"], facts["doctorName"]
    because = f" Reason: {reason.strip()}." if (reason or "").strip() else ""
    level = "info"
    if kind == "cancelled":
        level, title = "warning", "Appointment cancelled"
        message = f"{patient}'s appointment with {doctor} on {now} was cancelled.{because}"
    elif kind == "no_show":
        level, title = "warning", "Patient did not attend"
        message = f"{patient} was marked as a no-show for {now} with {doctor}.{because}"
    else:
        title = "Appointment updated" if kind == "edited" else "Appointment rescheduled"
        message = (f"{patient}'s appointment was moved from {before} to {now} with {doctor}."
                   if before != now else
                   f"{patient}'s appointment on {now} is now with {doctor}.")
    _send(engine, tenant_id, "staff_appointment_changed", appointment_id,
          entity_type="appointment_changed", title=title, message=message, actor=actor,
          kind=level, user_ids=[facts["doctorId"]], branch_id=facts["branchId"])
    if previous and previous["doctorId"] != facts["doctorId"]:
        _send(engine, tenant_id, "staff_appointment_changed", appointment_id,
              entity_type="appointment_reassigned", title="Appointment moved to another doctor",
              message=f"{patient}'s appointment on {before} is no longer with you; it is now with"
                      f" {doctor} on {now}.", actor=actor, user_ids=[previous["doctorId"]])


def status_step(engine: Engine, tenant_id: str, appointment_id: str, status: str,
                actor: str) -> None:
    facts = _facts(engine, tenant_id, appointment_id)
    if not facts:
        return
    at = when(facts["appointmentDate"], facts["startTime"])
    if status == "checked_in":
        _send(engine, tenant_id, "staff_patient_arrived", appointment_id,
              entity_type="appointment_arrived", title="Patient arrived", actor=actor,
              message=f"{facts['patientName']} has arrived for their {at} appointment.",
              label="Open appointment", user_ids=[facts["doctorId"]])
    elif status == "completed":
        _send(engine, tenant_id, "staff_consultation_completed", appointment_id,
              entity_type="consultation_completed", title="Ready to check out", actor=actor,
              message=f"{facts['patientName']} has finished the consultation with"
                      f" {facts['doctorName']} ({at}) and is ready to check out.",
              label="Open appointment", kind="success", permission_slugs=_CHECKOUT,
              branch_id=facts["branchId"])


def released(engine: Engine, tenant_id: str, appointment_id: str) -> None:
    """An unpaid online booking given back (sendAppointmentChangedNotice, kind 'released'):
    the doctor and the front desk, but not the clinic's other doctors."""
    from app.modules.notifications.service import notifications_notices_service as staff

    facts = _facts(engine, tenant_id, appointment_id)
    if not facts:
        return
    now = when(facts["appointmentDate"], facts["startTime"])
    staff.notify_staff(
        engine, tenant_id, "staff_appointment_changed", title="Unpaid booking released",
        message=f"{facts['patientName']}'s online booking with {facts['doctorName']} on {now}"
                " was released because the payment was not completed.",
        entity_type="appointment_changed", entity_id=appointment_id,
        user_ids=[facts["doctorId"]], permission_slugs=["tenant:opd.appointment:booking"],
        broadcast_excludes_doctors=True, branch_id=facts["branchId"], kind="warning",
        action_label="View appointment",
        action_url=f"/opd/appointments?appointmentId={appointment_id}")

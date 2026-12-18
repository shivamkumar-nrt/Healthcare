"""Booking, editing, moving and progressing an appointment, and its vitals.

The patient's booking confirmation is sent; the reschedule and status messages
(PatientCommunicationsService.sendAppointmentRescheduled / sendAppointmentStatusUpdate) are not.
"""

import logging

from fastapi import Request

from app.core import realtime
from app.core.activity import log_activity
from app.common.guards.auth import User
from app.core.branches import assert_branch_allowed
from app.common.filters.errors import bad_request, not_found
from app.modules.appointments.repository import appointments_repository as db
from app.modules.appointments.repository import appointments_writes_repository as repo
from app.modules.appointments.service import appointments_invoicing_service as invoicing
from app.modules.appointments.service import appointments_mapper_service as mapper
from app.modules.appointments.service import appointments_notices_service as notices
from app.modules.appointments.service import appointments_reads_service as reads
from app.modules.appointments.service import appointments_slots_service as slots
from app.modules.billing.service import billing_notices_service as billing_notices
from app.modules.patient_portal_booking.service import patient_portal_booking_notices_service as patient_notices
from app.modules.appointments.entity.appointments_entity import STATUSES, TRANSITIONS, number  # noqa: F401

logger = logging.getLogger("klinivate")

_SLOT_FIELDS = ("doctorId", "departmentId", "branchId", "appointmentDate", "startTime", "visitType")


def _engine(request: Request):
    return request.app.state.engine


def _find(request, user, appointment_id: str) -> dict:
    with _engine(request).connect() as conn:
        return mapper.find(conn, user.tenant_id, appointment_id)


def _branch(request, user, branch_id: str) -> None:
    with _engine(request).connect() as conn:
        assert_branch_allowed(conn, user, branch_id)


def _detail(request, user, appointment_id: str) -> dict:
    with _engine(request).connect() as conn:
        return reads.get(conn, user, appointment_id, check_branch=False)


def _value(given, current):
    return current if given is None else given


def _trimmed(value):
    return (value or "").strip() or None


def assert_visit_open(request, user, appointment: dict) -> None:
    if appointment["status"] != "completed":
        return
    with _engine(request).connect() as conn:
        live = [r["status"] for r in repo.invoice_statuses(conn, user.tenant_id, appointment["id"])
                if r["status"] != "cancelled"]
    if live and all(status == "paid" for status in live):
        raise bad_request("This visit is checked out and paid, so it can no longer be changed.")


def assert_consultation_open(appointment: dict) -> None:
    if appointment["status"] == "completed":
        raise bad_request("This consultation is completed and can no longer be edited.")


def take_over_online_booking(request, user, appointment_id: str) -> None:
    """Staff acting on a booking end its online payment hold."""
    with _engine(request).begin() as conn:
        repo.release_payment_hold(conn, user.tenant_id, appointment_id)


def allocate_token(conn, tenant_id: str, branch_id: str, day: str, visit_type: str,
                   exclude: str | None = None) -> str:
    highest = 0
    for row in repo.day_tokens(conn, tenant_id, branch_id, day, visit_type):
        digits = (row["tokenNumber"] or "").removeprefix("T-")
        if row["id"] != exclude and digits.isdigit():
            highest = max(highest, int(digits))
    return f"T-{highest + 1:03d}"


def _update(conn, appointment_id: str, values: dict) -> None:
    repo.update_appointment(conn, appointment_id, values)


def _log(conn, request, user, action: str, appointment_id: str, old, new) -> None:
    log_activity(conn, request, user, action, "appointment", appointment_id, old, new)


def create(request: Request, user: User, dto: dict) -> dict:
    engine, tenant = _engine(request), user.tenant_id
    day = dto["appointmentDate"][:10]
    _branch(request, user, dto["branchId"])
    with engine.begin() as conn:
        slots.assert_doctor_assigned(conn, tenant, dto["doctorId"], dto["branchId"])
        patient = repo.linked_patient(conn, tenant, dto["patientId"])
        if not patient:
            raise not_found("Patient not found")
        slots.resolve_doctor(conn, tenant, dto["doctorId"])
        slots.resolve_active(conn, tenant, "departments", dto["departmentId"], "Department")
        slots.resolve_active(conn, tenant, "branches", dto["branchId"], "Branch")
        schedule, session, end_time = slots.resolve_slot(
            conn, tenant, day=day, start_time=dto["startTime"], doctor_id=dto["doctorId"],
            branch_id=dto["branchId"], visit_type=_value(dto.get("visitType"), "OPD"),
            department_id=dto["departmentId"])
        values = {
            "tenantId": tenant, "patientId": patient["id"], "doctorId": dto["doctorId"],
            "departmentId": dto["departmentId"], "branchId": dto["branchId"],
            "scheduleId": schedule["id"], "scheduleSessionId": session["id"],
            "appointmentDate": day, "startTime": dto["startTime"], "endTime": end_time,
            "visitType": session["type"], "status": "scheduled",
            "tokenNumber": allocate_token(conn, tenant, dto["branchId"], day, session["type"]),
            "reason": _trimmed(dto.get("reason")), "notes": _trimmed(dto.get("notes")),
        }
        created = repo.insert_appointment(conn, values)
    try:
        invoice = invoicing.ensure_invoice(engine, tenant, {**values, "id": created}, user.id)
        if invoice:  # createConsultationInvoiceForAppointment tells the patient the bill is ready
            billing_notices.invoice_generated(engine, invoice)
    except Exception as error:  # a booking stands even if its invoice could not be raised
        logger.warning("invoice_generation_failed for %s: %s", created, type(error).__name__)
    try:  # PatientCommunicationsService.sendAppointmentCreated
        patient_notices.patient_booked(engine, created)
    except Exception as error:
        logger.warning("notification_failed for %s: %s", created, type(error).__name__)
    with engine.begin() as conn:
        _log(conn, request, user, "CREATE", created, None,
             {k: values[k] for k in ("patientId", "doctorId", "visitType", "appointmentDate",
                                     "startTime", "status")})
    notices.booked(engine, tenant, created, user.id)
    realtime.appointment_changed(engine, tenant, created)
    return _detail(request, user, created)


def _moved(conn, user, appointment: dict, dto: dict, doctor_id: str, branch_id: str) -> str:
    """The checks an edit and a reschedule share; returns the department."""
    tenant = user.tenant_id
    assert_branch_allowed(conn, user, branch_id)
    slots.assert_doctor_assigned(conn, tenant, doctor_id, branch_id)
    department = dto.get("departmentId") or (
        appointment["departmentId"] if doctor_id == appointment["doctorId"]
        else slots.find_schedule(conn, tenant, doctor_id, branch_id)["departmentId"])
    slots.resolve_doctor(conn, tenant, doctor_id)
    slots.resolve_active(conn, tenant, "departments", department, "Department")
    slots.resolve_active(conn, tenant, "branches", branch_id, "Branch")
    return department


def _room(conn, tenant_id: str, room_id, branch_id: str):
    if not room_id:
        return None
    room = repo.active_room(conn, tenant_id, room_id)
    if not room:
        raise not_found("Procedure room not found")
    if room["branchId"] and room["branchId"] != branch_id:
        raise bad_request("That room belongs to a different branch than this appointment.")
    return room["id"]


_PREVIOUS = ("appointmentDate", "startTime", "doctorId")


def update(request: Request, user: User, appointment_id: str, dto: dict) -> dict:
    engine, tenant = _engine(request), user.tenant_id
    appointment = _find(request, user, appointment_id)
    assert_visit_open(request, user, appointment)
    _branch(request, user, appointment["branchId"])
    take_over_online_booking(request, user, appointment["id"])
    previous = {k: appointment[k] for k in _PREVIOUS}
    if appointment["status"] == "completed":
        raise bad_request("Completed appointments cannot be updated."
                          " Use reschedule before completion.")
    with engine.begin() as conn:
        values: dict = {}
        branch_id = _value(dto.get("branchId"), appointment["branchId"])
        refresh = False
        if any(key in dto for key in _SLOT_FIELDS):
            doctor_id = _value(dto.get("doctorId"), appointment["doctorId"])
            day = _value(dto.get("appointmentDate"), appointment["appointmentDate"])[:10]
            start = _value(dto.get("startTime"), appointment["startTime"])
            visit_type = _value(dto.get("visitType"), appointment["visitType"])
            department = _moved(conn, user, appointment, dto, doctor_id, branch_id)
            schedule, session, end_time = slots.resolve_slot(
                conn, tenant, day=day, start_time=start, doctor_id=doctor_id,
                branch_id=branch_id, visit_type=visit_type, department_id=department,
                exclude=appointment["id"],
                upcoming=not (day == appointment["appointmentDate"]
                              and start == appointment["startTime"]),
                clinic_open=not (day == appointment["appointmentDate"]
                                 and branch_id == appointment["branchId"]))
            refresh = (branch_id != appointment["branchId"]
                       or day != appointment["appointmentDate"]
                       or session["type"] != appointment["visitType"]
                       or not appointment["tokenNumber"])
            values.update(doctorId=doctor_id, departmentId=department, branchId=branch_id,
                          scheduleId=schedule["id"], scheduleSessionId=session["id"],
                          appointmentDate=day, startTime=start, endTime=end_time,
                          visitType=session["type"])
        for key in ("reason", "notes"):
            if key in dto:
                values[key] = _trimmed(dto[key])
        if "resourceId" in dto:
            values["resourceId"] = _room(conn, tenant, dto["resourceId"], branch_id)
        after = {**appointment, **values}
        if refresh:
            values["tokenNumber"] = allocate_token(
                conn, tenant, after["branchId"], after["appointmentDate"], after["visitType"],
                appointment["id"])
        changed = {k: v for k, v in values.items() if v != appointment[k]}
        if changed:
            _update(conn, appointment["id"], changed)
        _log(conn, request, user, "UPDATE", appointment["id"], previous,
             {**{k: after[k] for k in _PREVIOUS}, "operation": "update"})
    if any(after[k] != previous[k] for k in _PREVIOUS):
        notices.changed(engine, tenant, appointment["id"], "edited", user.id, previous)
    realtime.appointment_changed(engine, tenant, appointment["id"], previous["appointmentDate"])
    return _detail(request, user, appointment["id"])


def _early_visit(conn, user, appointment: dict, status: str) -> dict:
    """A patient seen before the booked day moves to today, with today's token."""
    booked = (appointment["appointmentDate"] or "")[:10]
    if not booked or status not in ("checked_in", "in_consultation", "completed"):
        return {}
    today = db.zoned_now(db.time_zone(conn, user.tenant_id))[0]
    if booked <= today:
        return {}
    return {"appointmentDate": today,
            "tokenNumber": allocate_token(conn, user.tenant_id, appointment["branchId"], today,
                                          appointment["visitType"], appointment["id"])}


def _assert_not_awaiting(request, user, appointment_id: str) -> None:
    with _engine(request).connect() as conn:
        invoice = mapper.invoice_of(conn, user.tenant_id, appointment_id)
    if invoice and invoice["paymentDeadlineAt"] and invoice["status"] in ("pending", "partial"):
        raise bad_request("This booking is awaiting online payment. The consultation can start"
                          " once the patient has paid or the hold ends.")


def set_status(request: Request, user: User, appointment_id: str, dto: dict) -> dict:
    engine, tenant = _engine(request), user.tenant_id
    status = dto["status"]
    appointment = _find(request, user, appointment_id)
    previous = appointment["status"]
    if status != previous:
        assert_visit_open(request, user, appointment)
    _branch(request, user, appointment["branchId"])
    if status not in TRANSITIONS.get(previous, ()):
        raise bad_request(f"Appointment cannot transition from {previous} to {status}.")
    if status in ("checked_in", "in_consultation", "completed"):
        take_over_online_booking(request, user, appointment["id"])
    if status == "in_consultation":
        _assert_not_awaiting(request, user, appointment["id"])
        with engine.connect() as conn:
            invoice = mapper.invoice_of(conn, tenant, appointment["id"])
        if not invoice or invoice["status"] not in ("paid", "partial"):
            raise bad_request("Consultation cannot start until consultation invoice is paid"
                              " or waived.")
    dropping = status in ("cancelled", "no_show")
    reason = None
    with engine.begin() as conn:
        moved = _early_visit(conn, user, appointment, status)
        values = {"status": status, **moved}
        if dropping:
            reason = (dto.get("cancellationReason") or "").strip()
            values.update(cancellationReason=reason, cancelledByUserId=user.id)
        _update(conn, appointment["id"], values)
        if dropping:
            repo.stamp_cancelled(conn, appointment["id"])
        old = {"status": previous}
        new = {"status": status}
        if moved:
            old["appointmentDate"] = appointment["appointmentDate"]
            new.update(moved)
        if dropping:
            new["cancellationReason"] = reason
        _log(conn, request, user, "STATUS_CHANGE", appointment["id"], old, new)
    if dropping:
        invoicing.refund_cancelled_visit(engine, user, appointment["id"])
        notices.changed(engine, tenant, appointment["id"], status, user.id, reason=reason)
    else:
        notices.status_step(engine, tenant, appointment["id"], status, user.id)
    realtime.appointment_changed(engine, tenant, appointment["id"], appointment["appointmentDate"])
    return _detail(request, user, appointment["id"])


def start_unpaid(request: Request, user: User, appointment_id: str, dto: dict) -> dict:
    engine, tenant = _engine(request), user.tenant_id
    appointment = _find(request, user, appointment_id)
    if not dto["reason"].strip():
        raise bad_request("Reason is required to start consultation without payment.")
    if "in_consultation" not in TRANSITIONS.get(appointment["status"], ()):
        raise bad_request(f"Appointment cannot transition from {appointment['status']}"
                          " to in_consultation.")
    take_over_online_booking(request, user, appointment["id"])
    _assert_not_awaiting(request, user, appointment["id"])
    raised = invoicing.ensure_invoice(engine, tenant, appointment, user.id)
    if raised:
        try:
            billing_notices.invoice_generated(engine, raised)
        except Exception as error:
            logger.warning("invoice_generated_send_failed for %s: %s", raised, type(error).__name__)
    with engine.connect() as conn:
        invoice = mapper.invoice_of(conn, tenant, appointment["id"])
    if not invoice:
        raise not_found("Consultation invoice not found")
    if number(invoice["amountPaid"]) > 0 or (
            invoice["status"] == "paid" and number(invoice["total"]) > 0):
        raise bad_request("Invoice is already paid or partially paid."
                          " Use standard consultation start.")
    with engine.begin() as conn:
        moved = _early_visit(conn, user, appointment, "in_consultation")
        _update(conn, appointment["id"], {"status": "in_consultation", **moved})
    logger.info("start_consultation_without_payment appointment=%s actor=%s", appointment["id"],
                user.id)
    realtime.appointment_changed(engine, tenant, appointment["id"], appointment["appointmentDate"])
    return _detail(request, user, appointment["id"])


def reschedule(request: Request, user: User, appointment_id: str, dto: dict) -> dict:
    engine, tenant = _engine(request), user.tenant_id
    appointment = _find(request, user, appointment_id)
    assert_visit_open(request, user, appointment)
    _branch(request, user, appointment["branchId"])
    previous = {k: appointment[k] for k in _PREVIOUS}
    if appointment["status"] == "completed":
        raise bad_request("Completed appointments cannot be rescheduled.")
    doctor_id = _value(dto.get("doctorId"), appointment["doctorId"])
    branch_id = _value(dto.get("branchId"), appointment["branchId"])
    day, start = dto["appointmentDate"][:10], dto["startTime"]
    with engine.begin() as conn:
        department = _moved(conn, user, appointment, dto, doctor_id, branch_id)
        schedule, session, end_time = slots.resolve_slot(
            conn, tenant, day=day, start_time=start, doctor_id=doctor_id, branch_id=branch_id,
            visit_type=_value(dto.get("visitType"), appointment["visitType"]),
            department_id=department, exclude=appointment["id"])
        values = {
            "doctorId": doctor_id, "departmentId": department, "branchId": branch_id,
            "scheduleId": schedule["id"], "scheduleSessionId": session["id"],
            "appointmentDate": day, "startTime": start, "endTime": end_time,
            "visitType": session["type"], "status": "scheduled", "cancellationReason": None,
            "cancelledAt": None, "cancelledByUserId": None,
            "tokenNumber": allocate_token(conn, tenant, branch_id, day, session["type"],
                                          appointment["id"]),
            "notes": (dto.get("notes") or "").strip() or appointment["notes"],
        }
        _update(conn, appointment["id"], values)
        _log(conn, request, user, "UPDATE", appointment["id"], previous,
             {"appointmentDate": day, "startTime": start, "doctorId": doctor_id,
              "operation": "reschedule"})
    notices.changed(engine, tenant, appointment["id"], "rescheduled", user.id, previous)
    realtime.appointment_changed(engine, tenant, appointment["id"], previous["appointmentDate"])
    return _detail(request, user, appointment["id"])


_VITALS = ("pulse", "temp", "spo2", "weight", "height", "respiratoryRate", "painScore")


def vitals(request: Request, user: User, appointment_id: str, dto: dict) -> dict:
    appointment = _find(request, user, appointment_id)
    assert_consultation_open(appointment)
    take_over_online_booking(request, user, appointment["id"])
    values = {key: dto.get(key) or 0 for key in _VITALS}
    values.update(bp=(dto.get("bp") or "").strip(), notes=_trimmed(dto.get("notes")),
                  recordedByUserId=user.id)
    with _engine(request).begin() as conn:
        key = {"tenant": user.tenant_id, "appointment": appointment["id"]}
        existing = repo.vitals_row(conn, key)
        if existing:
            repo.update_vitals(conn, existing["id"], values)
        else:
            insert = {**values, "tenantId": user.tenant_id, "appointmentId": appointment["id"],
                      "patientId": appointment["patientId"]}
            repo.insert_vitals(conn, insert)
        saved = repo.saved_vitals(conn, key)
        saved["recordedByUser"] = db.users(conn, [saved["recordedByUserId"]]).get(
            saved["recordedByUserId"])
    return mapper.vitals_summary(saved)

"""createBookingAppointment and friends. Every existing appointment is looked up by patient id."""

import json
import logging
import time
from datetime import timedelta

from fastapi import Request
from app.core import clock
from app.common.guards.auth import User
from app.common.filters.errors import bad_request, not_found
from app.modules.appointments.service import appointments_invoicing_service as invoicing
from app.modules.appointments.service import appointments_slots_service as slots
from app.modules.appointments.service import appointments_writes_service as writes
from app.modules.billing.service import billing_notices_service as billing_notices
from app.modules.patient_portal_auth.service.patient_portal_auth_service import ensure_link
from app.modules.patient_portal_booking.repository import patient_portal_booking_repository as repo
from app.modules.patient_portal_booking.service import patient_portal_booking_notices_service as notices
from app.modules.patient_portal_booking.entity.patient_portal_booking_entity import HOLD_MINUTES, NIL_ACTOR, TTL
from app.modules.patient_portal_documents.service.patient_portal_documents_service import clinic_ids
from app.modules.patient_portal_notifications.service.patient_portal_notifications_service import require_patient
from app.modules.patient_portal_public.service import patient_portal_public_browse_service as browse
from app.modules.patient_portal_visits.service import patient_portal_visits_service as visits

logger = logging.getLogger("klinivate")

_booked: dict[tuple, tuple[str, float]] = {}


def _mine(conn, patient_id: str, appointment_id: str) -> dict:
    """findAppointmentForPatientOrThrow: any clinic, but only the patient's own row."""
    row = repo.find_mine(conn, patient_id, appointment_id)
    if not row:
        raise not_found(f"Appointment {appointment_id} not found")
    return dict(row)


def _own(engine, patient_id: str, appointment_id: str) -> dict:
    with engine.connect() as conn:
        require_patient(conn, patient_id)
        return _mine(conn, patient_id, appointment_id)


def _assert_amendable(appointment: dict, action: str) -> None:
    if appointment["status"] not in visits.AMENDABLE:
        raise bad_request(f"Only scheduled appointments can be {action}.")


def _booked_dto(engine, patient_id: str, appointment_id: str) -> dict:
    """mapBookedAppointment: from the patient's list, so only their linked clinics."""
    linked = clinic_ids(engine, patient_id)
    with engine.connect() as conn:
        found = visits.appointments(conn, patient_id, linked, only=appointment_id)
    if not found:
        raise not_found("Booked appointment not found")
    return found[0]


def _created_dto(engine, patient_id: str, appointment_id: str) -> dict:
    with engine.connect() as conn:
        tenant = _mine(conn, patient_id, appointment_id)["tenant"]
        return visits.appointments(conn, patient_id, [tenant], only=appointment_id)[0]


def _log(engine, tenant: str, action: str, appointment_id: str, old, new) -> None:
    """The clinic's trail; a portal patient is no tenant user, so the actor is nil."""
    try:
        with engine.begin() as conn:
            repo.insert_activity_log(conn, {
                "tenant": tenant, "actor": NIL_ACTOR, "action": action, "id": appointment_id,
                "old": None if old is None else json.dumps(old), "new": json.dumps(new)})
    except Exception as error:  # the trail never fails the change
        logger.warning("appointment activity not logged: %s", type(error).__name__)


def _safely(what: str, call, *args) -> None:
    try:
        call(*args)
    except Exception as error:
        logger.warning("%s failed: %s", what, type(error).__name__)


def availability(request: Request, user: User, appointment_id: str, day: str) -> dict:
    engine = request.app.state.engine
    appointment = _own(engine, user.id, appointment_id)
    _assert_amendable(appointment, "rescheduled")
    with engine.connect() as conn:
        return browse.availability(conn, appointment["tenant"], {
            "doctorId": appointment["doctor"], "branchId": appointment["branch"],
            "appointmentDate": day, "visitType": appointment["visitType"],
            "excludeAppointmentId": appointment["id"]})


def _priced(conn, tenant: str, doctor: str, type_id: str | None) -> dict | None:
    if not type_id:
        return None
    row = repo.find_consultation_type(conn, tenant, doctor, type_id)
    if not row:
        raise bad_request("The selected consultation is not offered by this doctor.")
    return {"amount": row["amount"], "description": f"Consultation Fee ({row['name']})",
            "tax": {"taxRateId": row["taxRateId"],
                    "gstPercent": "0.00" if row["gstPercent"] is None else row["gstPercent"],
                    "taxTreatment": row["taxTreatment"] or "exempt"}}


def _recent_duplicate(conn, patient_id: str, dto: dict) -> str | None:
    """The same slot booked by this patient in the last three minutes.

    As in NestJS the limit is local time while "createdAt" holds database time, so the two
    agree only when both run in one time zone.
    """
    keys = ("tenantId", "doctorId", "departmentId", "branchId", "startTime")
    return repo.recent_duplicate(conn, {
        **{k: dto[k] for k in keys}, "appointmentDate": dto["appointmentDate"][:10],
        "p": patient_id, "since": clock.now_local() - timedelta(minutes=3)})


def _take_slot(engine, patient_id: str, tenant: str, dto: dict) -> dict:
    """Check the slot and insert in one transaction, under the doctor-day lock."""
    day = dto["appointmentDate"][:10]
    with engine.begin() as conn:
        slots.assert_doctor_assigned(conn, tenant, dto["doctorId"], dto["branchId"])
        slots.resolve_doctor(conn, tenant, dto["doctorId"])
        slots.resolve_active(conn, tenant, "departments", dto["departmentId"], "Department")
        slots.resolve_active(conn, tenant, "branches", dto["branchId"], "Branch")
        schedule, session, end = slots.resolve_slot(
            conn, tenant, day=day, start_time=dto["startTime"], doctor_id=dto["doctorId"],
            branch_id=dto["branchId"],
            visit_type="OPD" if dto.get("visitType") is None else dto["visitType"],
            department_id=dto["departmentId"])
        values = {
            "tenantId": tenant, "patientId": patient_id, "doctorId": dto["doctorId"],
            "departmentId": dto["departmentId"], "branchId": dto["branchId"],
            "scheduleId": schedule["id"], "scheduleSessionId": session["id"],
            "appointmentDate": day, "startTime": dto["startTime"], "endTime": end,
            "visitType": session["type"], "status": "scheduled",
            "tokenNumber": writes.allocate_token(conn, tenant, dto["branchId"], day,
                                                 session["type"]),
            "reason": (dto.get("reason") or "").strip() or None,
            "notes": (dto.get("notes") or "").strip() or None,
        }
        created = str(repo.insert_appointment(conn, values))
    return {**values, "id": created}


def _invoice(engine, tenant: str, appointment: dict, priced: dict | None) -> None:
    """A booking stands even if its invoice could not be raised."""
    try:
        invoice_id = invoicing.ensure_invoice(engine, tenant, appointment, None, priced)
    except Exception as error:
        logger.warning("invoice_generation_failed for %s: %s", appointment["id"],
                       type(error).__name__)
        return
    if invoice_id:
        _safely("invoice notice", billing_notices.invoice_generated, engine, invoice_id)


def create(request: Request, user: User, dto: dict, idempotency_key: str | None) -> dict:
    engine = request.app.state.engine
    tenant = dto["tenantId"]
    with engine.connect() as conn:
        require_patient(conn, user.id)
        browse.bookable_tenant(conn, tenant)
    key = (idempotency_key or "").strip()[:200]
    cache = (user.id, tenant.lower(), key) if key else None
    if cache:
        held = _booked.get(cache)
        if held and held[1] > time.monotonic():
            return _created_dto(engine, user.id, held[0])
        _booked.pop(cache, None)
    with engine.connect() as conn:
        duplicate = _recent_duplicate(conn, user.id, dto)
        priced = None if duplicate else _priced(conn, tenant, dto["doctorId"],
                                                dto.get("consultationTypeId"))
    if duplicate:
        if cache:
            _booked[cache] = (duplicate, time.monotonic() + TTL)
        return _created_dto(engine, user.id, duplicate)
    # A patient registered elsewhere may book here: the clinic sees linked patients only.
    ensure_link(engine, user.id, tenant)
    appointment = _take_slot(engine, user.id, tenant, dto)
    created = appointment["id"]
    _invoice(engine, tenant, appointment, priced)
    _safely("patient booking notice", notices.patient_booked, engine, created)
    _log(engine, tenant, "CREATE", created, None,
         {k: appointment[k] for k in ("patientId", "doctorId", "visitType", "appointmentDate",
                                      "startTime", "status")})
    _safely("staff booking notice", notices.staff_booked, engine, created)
    if cache:
        _booked[cache] = (created, time.monotonic() + TTL)
    booked = _created_dto(engine, user.id, created)
    if booked["invoiceId"]:
        # Paid online: the slot is held only while that can still happen.
        with engine.begin() as conn:
            repo.hold_invoice(conn, HOLD_MINUTES, booked["invoiceId"], tenant)
    return booked


def reschedule(request: Request, user: User, appointment_id: str, dto: dict) -> dict:
    engine = request.app.state.engine
    appointment = _own(engine, user.id, appointment_id)
    _assert_amendable(appointment, "rescheduled")
    tenant, doctor, branch = appointment["tenant"], appointment["doctor"], appointment["branch"]
    day, start = dto["appointmentDate"][:10], dto["startTime"]
    with engine.begin() as conn:
        slots.assert_doctor_assigned(conn, tenant, doctor, branch)
        slots.resolve_doctor(conn, tenant, doctor)
        slots.resolve_active(conn, tenant, "departments", appointment["department"], "Department")
        slots.resolve_active(conn, tenant, "branches", branch, "Branch")
        schedule, session, end = slots.resolve_slot(
            conn, tenant, day=day, start_time=start, doctor_id=doctor, branch_id=branch,
            visit_type=appointment["visitType"], department_id=appointment["department"],
            exclude=appointment["id"])
        writes._update(conn, appointment["id"], {
            "scheduleId": schedule["id"], "scheduleSessionId": session["id"],
            "appointmentDate": day, "startTime": start, "endTime": end,
            "visitType": session["type"], "status": "scheduled", "cancellationReason": None,
            "cancelledAt": None, "cancelledByUserId": None,
            "tokenNumber": writes.allocate_token(conn, tenant, branch, day, session["type"],
                                                 appointment["id"]),
            "notes": (dto.get("notes") or "").strip() or appointment["notes"],
        })
    _log(engine, tenant, "UPDATE", appointment["id"],
         {"appointmentDate": appointment["day"], "startTime": appointment["start"],
          "doctorId": doctor},
         {"appointmentDate": day, "startTime": start, "doctorId": doctor,
          "operation": "reschedule"})
    _safely("staff reschedule notice", notices.staff_moved, engine, appointment["id"],
            appointment)
    _safely("patient reschedule notice", notices.patient_moved, engine, appointment["id"])
    return _booked_dto(engine, user.id, appointment["id"])


def _pending_refunds(engine, appointment_id: str) -> tuple[str | None, int]:
    with engine.connect() as conn:
        row = repo.pending_refunds(conn, appointment_id)
    return (row[0], row[1]) if row else (None, 0)


def _refund(engine, tenant: str, appointment_id: str) -> None:
    """A paid visit that is dropped awaits a refund, and the patient is told once."""
    _, before = _pending_refunds(engine, appointment_id)
    invoicing.refund_cancelled_visit(engine, User(None, "PATIENT", tenant), appointment_id)
    invoice_id, after = _pending_refunds(engine, appointment_id)
    if after > before:
        _safely("refund notice", billing_notices.refund_requested, engine, invoice_id)


def cancel(request: Request, user: User, appointment_id: str) -> dict:
    engine = request.app.state.engine
    appointment = _own(engine, user.id, appointment_id)
    tenant = appointment["tenant"]
    if appointment["status"] == "cancelled":
        _refund(engine, tenant, appointment["id"])
        return _booked_dto(engine, user.id, appointment["id"])
    _assert_amendable(appointment, "cancelled")
    with engine.begin() as conn:
        writes._update(conn, appointment["id"], {
            "status": "cancelled", "cancellationReason": None,
            "cancelledAt": clock.now_local(), "cancelledByUserId": None})
    _log(engine, tenant, "STATUS_CHANGE", appointment["id"], {"status": appointment["status"]},
         {"status": "cancelled", "cancellationReason": None})
    _refund(engine, tenant, appointment["id"])
    _safely("patient cancel notice", notices.patient_cancelled, engine, appointment["id"])
    _safely("staff cancel notice", notices.staff_cancelled, engine, appointment["id"])
    return _booked_dto(engine, user.id, appointment["id"])

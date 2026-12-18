"""createBookingProcedure: the patient books a procedure; sittings are planned later by the clinic."""

import json
import logging
import math

from fastapi import Request
from sqlalchemy.engine import Engine

from app.core.activity import log_activity
from app.common.guards.auth import User
from app.core.branches import assert_branch_allowed, resolve_branch_for_write
from app.core import staff_notify
from app.common.filters.errors import bad_request
from app.modules.patient_portal_auth.service.patient_portal_auth_service import ensure_link
from app.modules.patient_portal_booking.service import patient_portal_booking_notices_service as notices
from app.modules.patient_portal_booking.entity.patient_portal_booking_entity import FRONT_DESK
from app.modules.patient_portal_notifications.service.patient_portal_notifications_service import require_patient
from app.modules.patient_portal_public.service import patient_portal_public_browse_service as browse
from app.modules.procedure_inventory.repository.procedure_inventory_common_repository import insert
from app.modules.patient_portal_procedure_booking.repository import patient_portal_procedure_booking_repository as repo
from app.modules.patient_portal_procedure_booking.entity.patient_portal_procedure_booking_entity import ACTIVE_STATUSES as _ACTIVE
from app.modules.procedure_workflow.service import procedure_workflow_service as workflow
from app.modules.procedure_workflow.service.procedure_workflow_notices_service import notify_staff

logger = logging.getLogger("klinivate")


def _assert_bookable(conn, tenant: str, procedure_id) -> None:
    """The catalogue filter is also enforced here; a package carries no procedure id."""
    if not procedure_id:
        return
    if not repo.is_online_bookable(conn, tenant, procedure_id):
        raise bad_request("This procedure is not available for online booking."
                          " Please book a consultation instead.")


def _reusable(conn, tenant: str, patient: str, dto: dict, source: dict) -> str | None:
    """A still-active deferred booking for the same patient, doctor, branch, slot and item."""
    catalog = dto["bookingType"] == "catalog"
    row = repo.find_deferred_booking(
        conn, tenant, patient, dto,
        source["procedureId"] if catalog else source["packageId"])
    return row["id"] if row and row["status"] in _ACTIVE else None


def _invoice_id(conn, patient: str, tenant: str, appointment: str, booking: str) -> str | None:
    found = repo.invoice_by_appointment(conn, patient, tenant, appointment)
    return found or repo.invoice_by_marker(conn, patient, tenant, booking)


def _announce(engine: Engine, tenant: str, appointment: str, name: str | None) -> None:
    """The patient's confirmation and the front desk's notice; neither can fail the booking."""
    try:
        notices.patient_booked(engine, appointment)
    except Exception as error:
        logger.warning("Procedure booking confirmation was not sent: %s", type(error).__name__)
    facts = notices._facts(engine, appointment)
    if not facts:
        return
    what = (name or "").strip() or "a procedure"
    who = (facts["name"] or "").strip() or "A patient"
    # The booked doctor hears from the booking itself, so only the front desk is told here.
    staff_notify.notify_staff(
        engine, facts["tenant"], "staff_appointment_booked",
        title="New online procedure booking",
        message=f"{who} booked {what} online with {facts['staffDoctor']} on"
                f" {notices.when(facts['day'], facts['start'])}.",
        entity_type="appointment_booked", entity_id=appointment, permission_slugs=FRONT_DESK,
        broadcast_excludes_doctors=True, branch_id=facts["branch"],
        action_label="View appointment",
        action_url=f"/opd/appointments?appointmentId={appointment}", kind="info")


def create(request: Request, patient_id: str, dto: dict) -> dict:
    engine = request.app.state.engine
    tenant = dto["tenantId"]
    with engine.connect() as conn:
        require_patient(conn, patient_id)
        browse.bookable_tenant(conn, tenant)
    ensure_link(engine, patient_id, tenant)
    with engine.connect() as conn:
        _assert_bookable(conn, tenant, dto.get("procedureId"))

    if dto["bookingType"] == "catalog":
        if not dto.get("procedureId") or dto.get("packageId"):
            raise bad_request("Catalog procedure booking requires procedureId only.")
    elif not dto.get("packageId") or dto.get("procedureId"):
        raise bad_request("Package procedure booking requires packageId only.")
    user = User(id=patient_id, type="PATIENT", tenant_id=tenant)
    doctor, branch = dto["doctorId"], dto["branchId"]
    notes = workflow._trimmed(dto.get("notes"))

    with engine.begin() as conn:
        workflow._patient(conn, tenant, patient_id)
        workflow._doctor(conn, tenant, doctor)
        assert_branch_allowed(conn, user, branch)
        workflow._doctor_at_branch(conn, tenant, doctor, branch)
        resolve_branch_for_write(conn, user, branch)
        source = workflow._booking_source(conn, tenant, dto)
        booking_id = _reusable(conn, tenant, patient_id, dto, source)
        if not booking_id:
            schedule, session, end = workflow._appointment_slot(conn, tenant, dto, None, "OPD")
            appointment = insert(conn, "appointments", {
                "tenantId": tenant, "patientId": patient_id, "doctorId": doctor,
                "departmentId": str(schedule["departmentId"]), "branchId": branch,
                "scheduleId": str(schedule["id"]), "scheduleSessionId": str(session["id"]),
                "appointmentDate": dto["appointmentDate"], "startTime": dto["startTime"],
                "endTime": end, "visitType": "OPD", "status": "scheduled", "reason": None,
                "notes": notes})
            booking_id = insert(conn, "procedure_bookings", {
                "tenantId": tenant, "appointmentId": appointment, "patientId": patient_id,
                "doctorId": doctor, "branchId": branch, "bookingType": dto["bookingType"],
                "procedureId": source["procedureId"], "packageId": source["packageId"],
                "sourceSnapshot": json.dumps(source["snapshot"]),
                "scheduledDate": dto["appointmentDate"],
                "scheduledTime": dto["startTime"].strip(), "totalCost": source["total"],
                "createdBy": patient_id})
            data = workflow._booking_response(conn, tenant, booking_id)[1]
            log_activity(conn, request, user, "CREATE", "procedure_booking", booking_id, None, data)
        else:
            data = workflow._booking_response(conn, tenant, booking_id)[1]

    workflow._booking_invoice(engine, user, data, "pending", None)
    created = workflow.get_booking(engine, tenant, booking_id)
    first = created["scheduledCases"][0] if created["scheduledCases"] else None
    when = workflow.notice_when(
        first["scheduledDate"] if first else created["scheduledDate"],
        first["scheduledTime"] if first else created["scheduledTime"])
    at = f" at {created['branchName']}" if created["branchName"] else ""
    notify_staff(
        engine, tenant_id=tenant, actor_id=patient_id, event="staff_procedure_assigned",
        user_ids=[created["doctorId"]], title="Procedure booked for you",
        message=f"{created['displayName']} for {created['patientName'] or 'a patient'}"
                f" on {when}{at}.",
        entity_type="procedure_booking", entity_id=created["id"], action_label="Open sitting",
        action_url=f"/procedures/scheduled/{first['id']}" if first else "/procedures/schedule")

    with engine.connect() as conn:
        invoice = _invoice_id(conn, patient_id, tenant, created["appointmentId"], created["id"])
    if created["appointmentId"]:
        _announce(engine, tenant, created["appointmentId"], created["displayName"])
    cases = [c.get("procedureCategory") for c in created["scheduledCases"]]
    return {
        "id": created["id"], "procedureBookingId": created["id"],
        "appointmentId": created["appointmentId"], "invoiceId": invoice,
        "bookingType": created["bookingType"], "displayName": created["displayName"],
        "totalCost": float(created["totalCost"] or 0) if math.isfinite(
            float(created["totalCost"] or 0)) else 0,
        "visitType": "Surgery" if any(c in ("Major", "Surgical") for c in cases) else "Procedure"}

"""Two visit routes of visit-booking.service.ts: open a visit for editing and send its
confirmation. Booking and changing a visit are in visit_writes.py."""

import math
import re

from app.core import branches, staff_notice
from app.common.filters.errors import bad_request, not_found
from app.modules.appointments.service import appointments_mapper_service as mapper
from app.modules.booking.repository import booking_repository as common_repo
from app.modules.booking.repository import booking_visits_repository as repo

_THERAPIST_FEE = re.compile(r"^Therapist Fee \((.+)\)$")
_CONSULT_NOTES = re.compile(r"Consult type:\s*([^•]+?)\s*(?:•\s*([\s\S]*))?")


def confirm(engine, tenant_id: str, visit_id: str, resend: bool) -> dict:
    with engine.connect() as conn:
        group = repo.find_group(conn, tenant_id, visit_id)
        if not group:
            raise not_found("Visit not found")
        if group["confirmationSentAt"] and not resend:
            return {"sent": False, "alreadySent": True}
        if not group["confirmationMessage"]:
            raise bad_request("No confirmation message is available for this visit.")
        patient = repo.find_patient(conn, group["patientId"]) or {}
    staff_notice.send_for_event(
        engine, tenant_id, "booking_confirmation",
        f"Appointment confirmed — {group['reference']}", group["confirmationMessage"],
        patient.get("email"), phone=patient.get("phone"))
    with engine.begin() as conn:
        common_repo.mark_confirmation_sent(conn, visit_id)
    return {"sent": True, "alreadySent": False}


def _minutes(value) -> int | None:
    match = re.fullmatch(r"(\d{1,2}):(\d{2})", str(value or "")[:5].strip())
    if not match or int(match[1]) > 23 or int(match[2]) > 59:
        return None
    return int(match[1]) * 60 + int(match[2])


def _consult_notes(notes) -> tuple:
    value = (notes or "").strip()
    match = _CONSULT_NOTES.fullmatch(value)
    if not match:
        return None, value or None
    return match[1].strip() or None, (match[2] or "").strip() or None


def _number(value, otherwise=0):
    result = float(otherwise if value is None else value)
    return int(result) if result.is_integer() else result


def _fee_type(line: dict) -> str | None:
    match = _THERAPIST_FEE.match((line.get("name") or "").strip())
    return (match[1].strip() or None) if match else None


def _linked_sitting(conn, tenant_id: str, appointment: dict) -> dict | None:
    row = repo.linked_case_id(conn, tenant_id, appointment["id"], appointment["bookingGroupId"])
    if not row:
        return None
    return repo.case_by_id(conn, row)


def _procedure(conn, sitting: dict) -> dict:
    tenant = sitting["tenantId"]

    def own(table, row_id):
        return common_repo.own(conn, table, tenant, row_id)

    catalog = own("procedure_catalog", sitting["procedureId"]) or {}
    room = (own("procedure_rooms", sitting["roomId"]) if sitting["roomId"] else None) or {}
    reserved = repo.room_reservation(conn, tenant, sitting["id"])
    held = 0
    if reserved and reserved[0] and reserved[1]:
        held = (math.floor((reserved[1] - reserved[0]).total_seconds() / 60 + 0.5)
                - (room.get("turnaroundTime") or 0))
    # Sittings booked since rooms went carry their own length.
    own_length = sitting.get("durationMinutes")
    if own_length and own_length >= 5:
        duration = own_length
    elif held >= 5:
        duration = held
    else:
        minutes = catalog.get("estimatedDurationMinutes")
        duration = (30 if minutes is None else minutes) or 30

    lines = sitting.get("additionalServices") or []
    consultant = sitting.get("consultantId")
    return {
        "scheduledCaseId": sitting["id"],
        "kind": "package-sitting" if sitting["packageItemIndex"] is not None else "catalog",
        "procedureId": sitting["procedureId"],
        "procedureName": catalog.get("name") or "Procedure",
        "isAestheticConsultation": catalog.get("systemKey") == "aesthetic-consultation",
        "therapistId": None if consultant and sitting["doctorId"] == consultant
        else sitting["doctorId"],
        "consultantId": consultant,
        "branchId": sitting["branchId"],
        "roomId": sitting["roomId"],
        "roomLabel": room.get("name") if sitting["roomLabel"] is None else sitting["roomLabel"],
        "scheduledDate": sitting["scheduledDate"],
        "scheduledTime": (sitting["scheduledTime"] or "")[:5],
        "durationMinutes": duration,
        "patientPackageId": sitting.get("patientPackageId"),
        "price": _number(sitting["totalCost"]),
        "status": sitting["status"],
        # The therapist fee reopens as the fee picked, so saving does not charge it twice.
        "services": [{
            "procedureCatalogId": line.get("procedureCatalogId"), "name": line.get("name"),
            "quantity": _number(line.get("quantity"), 1),
            "unitPrice": _number(line.get("unitPrice")),
            "source": "procedure" if line.get("procedureCatalogId") else "custom",
        } for line in lines if not _fee_type(line)],
        "therapistFeeType": next((found for line in lines if (found := _fee_type(line))), None),
    }


def edit_state(engine, user, appointment_id: str) -> dict:
    tenant = user.tenant_id
    with engine.connect() as conn:
        appointment = mapper.find(conn, tenant, appointment_id)
        branches.assert_branch_allowed(conn, user, appointment["branchId"])
        group = None
        if appointment["bookingGroupId"]:
            group = repo.find_group(conn, tenant, appointment["bookingGroupId"])
        sitting = _linked_sitting(conn, tenant, appointment)
        lines = repo.appointment_lines(conn, tenant, appointment["id"])
        procedure = _procedure(conn, sitting) if sitting else None
    kind, notes = _consult_notes(appointment["notes"])
    start, end = _minutes(appointment["startTime"]), _minutes(appointment["endTime"])
    length = end - start if start is not None and end is not None and end > start else 15
    return {
        "visitId": group and group["id"],
        "reference": group and group["reference"],
        "patientId": appointment["patientId"],
        "timingMode": group["timingMode"] if group else "independent",
        "consult": {
            "appointmentId": appointment["id"], "doctorId": appointment["doctorId"],
            "departmentId": appointment["departmentId"], "branchId": appointment["branchId"],
            "appointmentDate": appointment["appointmentDate"],
            "startTime": (appointment["startTime"] or "")[:5], "durationMinutes": length,
            "consultType": kind, "notes": notes, "status": appointment["status"],
            "services": [{
                "procedureCatalogId": line["procedureCatalogId"], "name": line["name"],
                "quantity": line["quantity"], "unitPrice": _number(line["unitPrice"]),
                "source": line["source"]} for line in lines],
        },
        "procedure": procedure,
    }

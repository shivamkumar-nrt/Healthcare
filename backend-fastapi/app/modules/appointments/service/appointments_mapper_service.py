"""Port of appointments.mapper.ts, plus loading an appointment with its relations."""

import re
from datetime import UTC, datetime, date

from sqlalchemy.engine import Connection

from app.common.filters.errors import not_found
from app.common.guards.auth import is_uuid
from app.modules.appointments.repository import appointments_repository as db
from app.modules.appointments.repository import appointments_mapper_repository as repo
from app.modules.appointments.entity.appointments_entity import ACTIVE, age, number

ONLINE_BOOKING_REASON = re.compile(r".+ booking", re.IGNORECASE)
BILLING_LABELS = {"paid": "Paid", "partial": "Partial", "refunded_pending": "Refund Pending",
                  "refunded": "Refunded", "cancelled": "Cancelled", "pending": "Pending"}
STATUS_LABELS = {"in_consultation": "In-Progress", "checked_in": "Checked-In",
                 "completed": "Completed", "cancelled": "Cancelled", "no_show": "No-Show"}


def doctor_name(profile) -> str:
    profile = profile or {}
    name = " ".join(filter(None, ((profile.get("firstName") or "").strip(),
                                  (profile.get("lastName") or "").strip()))).strip()
    return name or "Unknown Doctor"


def name_of(user) -> str:
    return doctor_name(user and user.get("profile"))


def profile_field(user, key):
    return ((user or {}).get("profile") or {}).get(key)


def chief_complaint(appointment) -> str | None:
    reason = (appointment["reason"] or "").strip()
    return reason if reason and not ONLINE_BOOKING_REASON.fullmatch(reason) else None


def consultation_type(reason, notes) -> str:
    """The mapper's order: follow-up before walk-in before emergency."""
    value = f"{reason or ''} {notes or ''}".lower()
    if "follow-up" in value or "follow up" in value:
        return "Follow-up"
    if "walk-in" in value or "walk in" in value:
        return "Walk-in"
    if "emergency" in value or "urgent" in value:
        return "Emergency"
    return "New Visit"


def load(conn: Connection, ids: list[str], *, departed_doctors: bool = False) -> list[dict]:
    """The appointments of `ids` (already scoped by the caller), in that order."""
    found = db.keyed(conn, "appointments", ids, deleted=True)
    items = [found[i] for i in ids if i in found]
    column = lambda key: [a[key] for a in items]
    patients = db.keyed(conn, "patients", column("patientId"))
    doctors = db.users(conn, column("doctorId"))
    if departed_doctors:
        missing = [d for d in column("doctorId") if d not in doctors]
        doctors.update(db.users(conn, missing, deleted=True))
    departments = db.keyed(conn, "departments", column("departmentId"))
    branches = db.keyed(conn, "branches", column("branchId"))
    resources = db.keyed(conn, "procedure_rooms", column("resourceId"))
    series = db.keyed(conn, "appointment_series", column("seriesId"))
    meetings = db.keyed(conn, "appointment_meetings", ids, key="appointmentId")
    prescriptions = db.keyed(conn, "appointment_prescriptions", ids, key="appointmentId")
    lines = db.grouped(conn, "appointment_prescription_items", "prescriptionId",
                       [p["id"] for p in prescriptions.values()],
                       ' ORDER BY "sortOrder", "createdAt"')
    for prescription in prescriptions.values():
        prescription["items"] = lines.get(prescription["id"], [])
    vitals = db.keyed(conn, "appointment_vitals", ids, key="appointmentId")
    recorders = db.users(conn, [v["recordedByUserId"] for v in vitals.values()])
    for vital in vitals.values():
        vital["recordedByUser"] = recorders.get(vital["recordedByUserId"])
    services = db.grouped(conn, "appointment_services", "appointmentId", ids,
                          ' ORDER BY "sortOrder", "createdAt"')
    for a in items:
        a["patient"] = patients.get(a["patientId"])
        a["doctor"] = doctors.get(a["doctorId"])
        a["department"] = departments.get(a["departmentId"])
        a["branch"] = branches.get(a["branchId"])
        a["resource"] = resources.get(a["resourceId"])
        a["series"] = series.get(a["seriesId"])
        a["meeting"] = meetings.get(a["id"])
        a["prescription"] = prescriptions.get(a["id"])
        a["vitals"] = vitals.get(a["id"])
        a["services"] = services.get(a["id"], [])
    return items


def find(conn: Connection, tenant_id: str, appointment_id: str) -> dict:
    """findAppointmentOrThrow: no meeting or service lines, as that lookup joins neither."""
    row = is_uuid(appointment_id) and repo.find_id(conn, tenant_id, appointment_id)
    if not row:
        raise not_found("Appointment not found")
    appointment = load(conn, [row["id"]])[0]
    appointment["meeting"], appointment["services"] = None, []
    return appointment


def billing_summary(appointment_id: str, invoice) -> dict:
    invoice = invoice or {}
    status, deadline = invoice.get("status"), invoice.get("paymentDeadlineAt")
    return {
        "appointmentId": appointment_id,
        "invoiceId": invoice.get("id"),
        "paymentState": "paid" if status == "paid" else "unpaid",
        "awaitingOnlinePaymentUntil":
            deadline if deadline and status in ("pending", "partial") else None,
        "invoiceStatus": status,
        "amountPaid": number(invoice.get("amountPaid")),
        "amountDue": number(invoice.get("amountDue")),
        "total": number(invoice.get("total")),
        "discount": number(invoice.get("discount")),
        "paymentMethod": invoice.get("paymentMethod"),
    }


def invoice_of(conn: Connection, tenant_id: str, appointment_id: str) -> dict | None:
    return repo.invoice_of(conn, tenant_id, appointment_id)


def billing_summaries(conn: Connection, tenant_id: str, ids: list[str]) -> dict:
    """The list's summaries: they select no discount, so it reads 0."""
    if not ids:
        return {}
    found = repo.invoices_of(conn, tenant_id, ids)
    return {r["appointmentId"]: billing_summary(r["appointmentId"], {**r, "discount": 0})
            for r in found}


def linked_sittings(conn: Connection, tenant_id: str, appointments: list[dict]) -> dict:
    """Procedure sittings booked with each appointment (same booking, or from it)."""
    ids = [a["id"] for a in appointments]
    if not ids:
        return {}
    groups: dict = {}
    for a in appointments:
        if a["bookingGroupId"]:
            groups.setdefault(a["bookingGroupId"], []).append(a["id"])
    match = 's."sourceAppointmentId" IN :ids'
    if groups:
        match = f'({match} OR s."bookingGroupId" IN :groups)'
    sittings = repo.linked_sittings(conn, tenant_id, ids, list(groups), match)
    result: dict = {}
    listed = set(ids)
    for s in sittings:
        name = (s["pcName"] or "").strip()
        if not name:
            continue
        owners = [s["sourceAppointmentId"]] if s["sourceAppointmentId"] in listed else []
        owners += [i for i in groups.get(s["bookingGroupId"], []) if i not in owners]
        linked = {
            "id": s["id"], "name": name, "procedureId": s["pcId"],
            "date": s["scheduledDate"] or "", "time": (s["scheduledTime"] or "")[:5],
            "roomName": s["roomLabel"], "status": s["status"], "price": number(s["baseCost"]),
            "additionalServices": [
                {"name": line["name"].strip(),
                 "procedureCatalogId": line.get("procedureCatalogId"),
                 "quantity": number(line.get("quantity", 1)) or 1,
                 "amount": number(line.get("amount"))}
                for line in s["additionalServices"] or [] if (line.get("name") or "").strip()],
        }
        for owner in owners:
            result.setdefault(owner, []).append(linked)
    return result


def vitals_summary(vitals) -> dict | None:
    if not vitals:
        return None
    profile = (vitals.get("recordedByUser") or {}).get("profile")
    recorded_by = None
    if profile:
        recorded_by = " ".join(filter(None, ((profile["firstName"] or "").strip(),
                                             (profile["lastName"] or "").strip()))).strip() or None
    return {
        "bp": vitals["bp"], "pulse": vitals["pulse"], "temp": number(vitals["temp"]),
        "spo2": vitals["spo2"], "weight": number(vitals["weight"]),
        "height": number(vitals["height"]), "respiratoryRate": vitals["respiratoryRate"],
        "painScore": vitals["painScore"], "notes": vitals["notes"], "recordedBy": recorded_by,
        "recordedAt": vitals["updatedAt"],
    }


def meeting_response(meeting) -> dict | None:
    if not meeting:
        return None
    return {key: meeting[key] for key in (
        "id", "provider", "status", "joinUrl", "failureReason", "createdAt", "updatedAt")}


def list_item(a: dict, billing: dict | None = None, sittings=()) -> dict:
    patient, doctor = a["patient"], a["doctor"]
    services = a["services"]
    names = [s["name"] for s in services if s["source"] == "procedure"]
    seen = {n.strip().lower() for n in names}
    for sitting in sittings:
        key = sitting["name"].strip().lower()
        if key and key not in seen:
            seen.add(key)
            names.append(sitting["name"])
    fee = billing["total"] if billing else number(profile_field(doctor, "consultationFee"))
    return {
        "id": a["id"],
        "tokenNumber": a["tokenNumber"],
        "patientId": a["patientId"],
        "patientNumber": patient["patientNumber"],
        "patientName": patient["fullName"],
        "patientAge": age(patient["dateOfBirth"]),
        "patientGender": patient["gender"],
        "patientPhone": patient["phone"],
        "patientEmail": patient["email"],
        "doctorId": a["doctorId"],
        "doctorName": name_of(doctor),
        "doctorSpecialization": profile_field(doctor, "specialization"),
        "departmentId": a["departmentId"],
        "departmentName": a["department"]["name"],
        "branchId": a["branchId"],
        "branchName": a["branch"]["name"],
        "scheduleId": a["scheduleId"],
        "scheduleSessionId": a["scheduleSessionId"],
        "rescheduledFromAppointmentId": a["rescheduledFromAppointmentId"],
        "appointmentDate": a["appointmentDate"],
        "startTime": a["startTime"],
        "endTime": a["endTime"],
        "visitType": a["visitType"],
        "status": a["status"],
        "reason": a["reason"],
        "notes": a["notes"],
        "resourceId": a["resourceId"],
        "resourceName": a["resource"]["name"] if a["resource"] else None,
        "seriesId": a["seriesId"],
        "seriesIndex": a["seriesIndex"],
        "seriesTotal": a["series"]["occurrenceCount"] if a["series"] else None,
        "cancellationReason": a["cancellationReason"],
        "cancelledAt": a["cancelledAt"],
        "fee": fee,
        "paymentStatus": BILLING_LABELS.get((billing or {}).get("invoiceStatus")),
        "awaitingOnlinePaymentUntil":
            (billing or {}).get("awaitingOnlinePaymentUntil") if a["status"] in ACTIVE else None,
        "meeting": meeting_response(a["meeting"]),
        "vitalsSummary": vitals_summary(a["vitals"]),
        "prescriptionStatus": a["prescriptionStatus"],
        "prescriptionCount": len(a["prescription"]["items"]) if a["prescription"] else 0,
        "primaryService": {"name": services[0]["name"],
                           "procedureCatalogId": services[0]["procedureCatalogId"]}
        if services else None,
        "serviceCount": len(services),
        "procedures": names,
        "linkedSittings": list(sittings),
        "prescribedAt": a["prescribedAt"],
        "createdAt": a["createdAt"],
        "updatedAt": a["updatedAt"],
    }


def queue_item(a: dict, wait_minutes: int, awaiting=None, is_paid: bool = False) -> dict:
    patient = a["patient"]
    return {
        "appointmentId": a["id"], "tokenNumber": a["tokenNumber"], "patientId": a["patientId"],
        "patientNumber": patient["patientNumber"], "patientName": patient["fullName"],
        "patientAge": age(patient["dateOfBirth"]), "patientGender": patient["gender"],
        "doctorId": a["doctorId"], "doctorName": name_of(a["doctor"]),
        "departmentId": a["departmentId"], "departmentName": a["department"]["name"],
        "branchId": a["branchId"], "branchName": a["branch"]["name"],
        "appointmentDate": a["appointmentDate"], "startTime": a["startTime"],
        "endTime": a["endTime"], "status": a["status"], "visitType": a["visitType"],
        "chiefComplaint": chief_complaint(a), "waitMinutes": wait_minutes,
        "hasVitals": bool(a["vitals"]), "vitalsSummary": vitals_summary(a["vitals"]),
        "appointmentNotes": a["notes"],
        "awaitingOnlinePaymentUntil": awaiting if a["status"] in ACTIVE else None,
        "isPaid": is_paid,
    }


def days_until(value: str | None) -> int:
    if not value:
        return 0
    return (date.fromisoformat(value[:10]) - datetime.now(UTC).date()).days


def follow_up_status(status, follow_up_date, appointment_status) -> str:
    if appointment_status in ("completed", "cancelled", "no_show"):
        return appointment_status
    if status and status != "scheduled":
        return status
    if not follow_up_date:
        return "scheduled"
    return "overdue" if days_until(follow_up_date) < 0 else "scheduled"


def follow_up_item(consultation: dict, follow_up: dict | None, prescription: dict) -> dict:
    visit = follow_up or consultation
    patient = visit["patient"]
    first = lambda *values: next((v for v in values if v is not None), None)
    return {
        "id": prescription["id"],
        "appointmentId": visit["id"],
        "consultationId": consultation["id"],
        "consultationDisplayId": consultation["tokenNumber"],
        "patientId": visit["patientId"],
        "patientNumber": patient["patientNumber"],
        "patientName": patient["fullName"],
        "patientAge": age(patient["dateOfBirth"]),
        "patientDateOfBirth": patient["dateOfBirth"],
        "patientAvatarUrl": patient["avatar"],
        "patientGender": patient["gender"],
        "patientPhone": patient["phone"],
        "doctorName": name_of(visit["doctor"]),
        "department": visit["department"]["name"],
        "branch": visit["branch"]["name"],
        "diagnosis": prescription["diagnosis"] or [],
        "chiefComplaint": chief_complaint(consultation),
        "originalDate": consultation["appointmentDate"],
        "followUpDate": first(prescription["followUpDate"], visit["appointmentDate"]),
        "followUpTime": first(prescription["followUpTime"], visit["startTime"]),
        "status": follow_up_status(prescription["followUpStatus"], prescription["followUpDate"],
                                   follow_up["status"] if follow_up else None),
        "mode": "Video" if visit["visitType"] == "Teleconsultation" else "In-Person",
        "notes": first(prescription["additionalNotes"], visit["notes"], consultation["notes"]),
        "daysUntil": days_until(prescription["followUpDate"]),
        "followUpTests": prescription["followUpTests"] or [],
        "followUpMonitoring": prescription["followUpMonitoring"] or [],
    }


def prescription_item(item: dict) -> dict:
    return {key: item[key] for key in (
        "id", "medication", "medicineId", "type", "dosage", "frequency", "route", "duration",
        "timing", "startFrom", "instructions", "quantity", "refills", "rawText", "sortOrder")}


def exercises(value) -> list[dict]:
    """Normalised on read: legacy rows held {name, duration, frequency}."""
    result = []
    for raw in value if isinstance(value, list) else []:
        if not isinstance(raw, dict):
            continue
        word = lambda key: raw[key].strip() if isinstance(raw.get(key), str) else ""
        activity = word("activity") or word("name")
        if not activity:
            continue
        detail = word("detail") or " · ".join(
            filter(None, (word("frequency"), word("duration"))))
        result.append({"activity": activity[:160], "detail": detail[:500] if detail else None})
    return result


_SUGGESTION = ("type", "dosage", "frequency", "route", "duration", "instructions", "quantity",
               "refills", "rawText", "timing", "startFrom")


def ai_suggestion(value: dict) -> dict:
    as_text = lambda key: value[key] if isinstance(value.get(key), str) else None
    medication = as_text("medication")
    return {"medication": "Unknown" if medication is None else medication,
            **{key: as_text(key) for key in _SUGGESTION}}


def ai_state(value) -> dict | None:
    if not isinstance(value, dict):
        return None
    record = lambda item: item if isinstance(item, dict) else None
    array = lambda item: item if isinstance(item, list) else []
    is_text = lambda item: isinstance(item, str)
    is_number = lambda item: isinstance(item, (int, float)) and not isinstance(item, bool)
    recording = record(value.get("recording")) or {}
    debug = record(value.get("requestDebug")) or {}
    or_text = lambda item, key, default: item[key] if is_text(item.get(key)) else default
    return {
        "transcript": [t for t in array(value.get("transcript")) if is_text(t)],
        "suggestions": [ai_suggestion(s) for s in array(value.get("suggestions"))
                        if isinstance(s, dict)],
        "reportReady": truthy(value.get("reportReady")),
        "reportProgress": value["reportProgress"] if is_number(value.get("reportProgress")) else 0,
        "reportStep": or_text(value, "reportStep", None),
        "aiReportSections": {k: truthy(v) for k, v in
                             (record(value.get("aiReportSections")) or {}).items()},
        "reportPayload": record(value.get("reportPayload")),
        "recording": {k: recording[k] for k in ("url", "mimeType", "fileName", "sizeBytes")}
        if all(is_text(recording.get(k)) for k in ("url", "mimeType", "fileName"))
        and is_number(recording.get("sizeBytes")) else None,
        "requestDebug": {
            "generatedAt": debug["generatedAt"],
            "transcript": debug["transcript"],
            "prompts": [{
                "provider": or_text(p, "provider", "unknown"),
                "model": or_text(p, "model", "unknown"),
                "purpose": or_text(p, "purpose", "prescription"),
                "label": or_text(p, "label", "prompt"),
                "userPrompt": or_text(p, "userPrompt", ""),
            } for p in array(debug.get("prompts")) if isinstance(p, dict)],
            "ragContext": record(debug.get("ragContext")) or {},
            "patientClinicalContext": record(debug.get("patientClinicalContext")),
            "followUpAvailabilityContext": record(debug.get("followUpAvailabilityContext")),
        } if is_text(debug.get("generatedAt")) and is_text(debug.get("transcript")) else None,
    }


def truthy(value) -> bool:
    """JavaScript's Boolean(): empty lists and objects are true."""
    return True if isinstance(value, (list, dict)) else bool(value)


MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")


def advised_date(value) -> str | None:
    value = (value or "").strip()[:10]
    if not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
        return None
    try:
        date.fromisoformat(value)
    except ValueError:
        return None
    return value


def advised_procedures(items) -> list[dict]:
    """normalizeAdvisedProcedures."""
    seen, result = set(), []
    clean = lambda value: " ".join((value or "").split())
    for item in items or []:
        name = clean(item.get("name"))
        if not name:
            continue
        procedure_id = clean(item.get("procedureId")) or None
        key = f"id:{procedure_id}" if procedure_id else f"name:{name.lower()}"
        if key in seen:
            continue
        seen.add(key)
        result.append({"procedureId": procedure_id, "name": name,
                       "instruction": (item.get("instruction") or "").strip() or None,
                       "date": advised_date(item.get("date"))})
        if len(result) >= 50:
            break
    return result


def patient_block(a: dict) -> dict:
    patient = a["patient"]
    return {
        "patientId": a["patientId"], "patientNumber": patient["patientNumber"],
        "patientName": patient["fullName"], "patientAge": age(patient["dateOfBirth"]),
        "patientGender": patient["gender"], "phone": patient["phone"], "email": patient["email"],
        "bloodGroup": patient["bloodGroup"], "allergies": patient["allergies"] or [],
        "medicalHistory": patient["medicalHistory"] or [],
        "currentMedications": patient["currentMedications"] or [],
    }


def prescription_detail(a: dict) -> dict:
    p = a["prescription"] or {}
    lists = lambda key: p.get(key) or []
    return {
        "context": {
            "appointmentId": a["id"], "prescriptionId": p.get("id"),
            "tokenNumber": a["tokenNumber"], "appointmentDate": a["appointmentDate"],
            "startTime": a["startTime"], "endTime": a["endTime"], "visitType": a["visitType"],
            "status": a["status"], "chiefComplaint": chief_complaint(a),
            "appointmentNotes": a["notes"], "doctorId": a["doctorId"],
            "doctorName": name_of(a["doctor"]),
            "doctorSpecialization": profile_field(a["doctor"], "specialization"),
            "departmentId": a["departmentId"], "departmentName": a["department"]["name"],
            "branchId": a["branchId"], "branchName": a["branch"]["name"],
            "prescriptionStatus": a["prescriptionStatus"],
            "prescriptionCount": len(lists("items")), "prescribedAt": a["prescribedAt"],
            "entryMode": p.get("entryMode") or "smart",
            "vitalsSummary": vitals_summary(a["vitals"]),
        },
        "patient": patient_block(a),
        "diagnosis": lists("diagnosis"),
        "additionalNotes": p.get("additionalNotes"),
        "items": [prescription_item(i) for i in lists("items")],
        "dietInclude": lists("dietInclude"),
        "dietAvoid": lists("dietAvoid"),
        "dietNotes": p.get("dietNotes"),
        "exercises": exercises(p.get("exercises")),
        "followUpDate": p.get("followUpDate"),
        "followUpTime": p.get("followUpTime"),
        "followUpCount": p.get("followUpCount"),
        "followUpFrequency": p.get("followUpFrequency"),
        "followUpTests": lists("followUpTests"),
        "followUpMonitoring": lists("followUpMonitoring"),
        "precautions": lists("precautions"),
        "redFlags": lists("redFlags"),
        "plannedProcedures": lists("plannedProcedures"),
        "procedureInstructions": p.get("procedureInstructions"),
        "advisedProcedures": (
            [{**item, "date": item.get("date")} for item in p["advisedProcedures"]]
            if p.get("advisedProcedures")
            else advised_procedures([{"name": n} for n in lists("plannedProcedures")])),
        "advice": p.get("advice"),
        "generalInstructions": p.get("generalInstructions"),
        "aiState": ai_state(p.get("aiState")),
    }


def board_item(a: dict) -> dict:
    p = a["prescription"] or {}
    patient = a["patient"]
    return {
        "appointmentId": a["id"], "prescriptionId": p.get("id"), "tokenNumber": a["tokenNumber"],
        "patientId": a["patientId"], "patientNumber": patient["patientNumber"],
        "patientName": patient["fullName"], "patientAge": age(patient["dateOfBirth"]),
        "patientGender": patient["gender"], "chiefComplaint": chief_complaint(a),
        "type": consultation_type(a["reason"], a["notes"]),
        "mode": "Video" if a["visitType"] == "Teleconsultation" else "In-Person",
        "statusLabel": STATUS_LABELS.get(a["status"], "Waiting"), "status": a["status"],
        "startTime": a["startTime"], "diagnosis": p.get("diagnosis") or [],
        "prescriptions": len(p.get("items") or []),
        "prescriptionStatus": a["prescriptionStatus"], "prescribedAt": a["prescribedAt"],
        "entryMode": p.get("entryMode") or "smart",
        "vitalsSummary": vitals_summary(a["vitals"]), "patient": patient_block(a),
    }


def timeline_item(a: dict, kind: str, payment_status, lab_orders=()) -> dict:
    p = a["prescription"] or {}
    return {
        "appointmentId": a["id"], "tokenNumber": a["tokenNumber"],
        "appointmentDate": a["appointmentDate"], "startTime": a["startTime"],
        "endTime": a["endTime"], "status": a["status"],
        "visitType": consultation_type(a["reason"], a["notes"]),
        "mode": "Video" if a["visitType"] == "Teleconsultation" else "In-Person",
        "doctorName": name_of(a["doctor"]), "departmentName": a["department"]["name"],
        "branchName": a["branch"]["name"], "chiefComplaint": chief_complaint(a),
        "vitals": vitals_summary(a["vitals"]), "diagnosis": p.get("diagnosis") or [],
        "prescriptionMedications": [i["medication"] for i in p.get("items") or []
                                    if i["medication"]],
        "labOrders": list(lab_orders), "followUpDate": p.get("followUpDate"),
        "notes": p["additionalNotes"] if p.get("additionalNotes") is not None else a["notes"],
        "paymentStatus": payment_status, "kind": kind,
    }

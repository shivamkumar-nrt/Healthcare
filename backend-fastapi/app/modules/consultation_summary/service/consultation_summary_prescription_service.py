"""PUT /appointments/:id/prescription: upsertAppointmentPrescription."""

import json
import logging
import re
from datetime import UTC, date, datetime

from fastapi import Request
from sqlalchemy.engine import Connection, Engine

from app.core import staff_notice, staff_notify
from app.common.guards.auth import User
from app.common.filters.errors import ApiError, bad_request
from app.modules.appointments.service import appointments_extras_service as extras
from app.modules.appointments.service import appointments_mapper_service as mapper
from app.modules.appointments.service import appointments_notices_service as notices
from app.modules.appointments.service import appointments_reads_service as reads
from app.modules.appointments.service import appointments_writes_service as writes
from app.modules.consultation_summary.repository import consultation_summary_repository as repo
from app.modules.consultation_summary.dto.consultation_summary_dto import trimmed_list
from app.modules.consultation_summary.entity.consultation_summary_entity import JSON_COLUMNS
from app.modules.patient_portal_booking.service import patient_portal_booking_notices_service as portal_notices
from app.modules.patient_portal_prescriptions.service import patient_portal_prescriptions_fulfilment_service as fulfilment
from app.modules.prescription_fulfilment.service import prescription_fulfilment_rules_service as rules
from app.modules.prescription_fulfilment.service import prescription_fulfilment_service as base

logger = logging.getLogger("klinivate")

_DAY = re.compile(r"(\d{4}-\d{2}-\d{2})")
_MONTHS = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
_WEEKDAYS = ("Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun")
_LISTS = ("diagnosis", "dietInclude", "dietAvoid", "followUpTests", "followUpMonitoring",
          "precautions", "redFlags", "plannedProcedures")
_JSON = JSON_COLUMNS


def _text(value) -> str | None:
    """normalizeNullableText."""
    return (value or "").strip() or None


# -- advised procedures (advised-procedures.ts) -----------------------------------------

def advised_date(value) -> str | None:
    found = re.fullmatch(r"(\d{4})-(\d{2})-(\d{2})", (value or "").strip()[:10])
    if not found:
        return None
    try:
        date(int(found[1]), int(found[2]), int(found[3]))
    except ValueError:
        return None
    return found[0]


def _clean(value) -> str:
    return re.sub(r"\s+", " ", value or "").strip()


def normalise_advised(items) -> list[dict]:
    seen, result = set(), []
    for item in items or []:
        name = _clean(item.get("name"))
        if not name:
            continue
        procedure = _clean(item.get("procedureId")) or None
        key = f"id:{procedure}" if procedure else f"name:{name.lower()}"
        if key in seen:
            continue
        seen.add(key)
        result.append({"procedureId": procedure, "name": name,
                       "instruction": (item.get("instruction") or "").strip() or None,
                       "date": advised_date(item.get("date"))})
        if len(result) >= 50:
            break
    return result


def _legacy(items: list[dict]) -> tuple[list[str], str | None]:
    lines = []
    for item in items:
        if not (item["instruction"] or item["date"]):
            continue
        day = item["date"]
        shown = f"{day[8:10]} {_MONTHS[int(day[5:7]) - 1]} {day[:4]}" if day else ""
        tail = f" \u2014 {item['instruction']}" if item["instruction"] else ""
        lines.append(f"{item['name']}{f' ({shown})' if shown else ''}{tail}")
    return [i["name"] for i in items], "\n".join(lines) or None


# -- the AI scribe's saved state ---------------------------------------------------------

def _boolean_map(value) -> dict:
    if not value:
        return {}
    if isinstance(value, dict):
        return {k: bool(v) for k, v in value.items()}
    if isinstance(value, list):
        return {str(i): bool(v) for i, v in enumerate(value)}
    if isinstance(value, str):
        return {str(i): True for i in range(len(value))}
    return {}


def _text_value(value) -> str | None:
    return _text(value) if isinstance(value, str) else None


def _text_list(value) -> list[str]:
    return trimmed_list([v for v in value if isinstance(v, str)]) if isinstance(value, list) else []


def _intake(payload) -> dict | None:
    found = payload.get("prePrescriptionIntake") if isinstance(payload, dict) else None
    if not isinstance(found, dict):
        return None
    result = {
        "chiefComplaint": _text_value(found.get("chiefComplaint")),
        "problemSummary": _text_value(found.get("problemSummary")),
        "symptoms": _text_list(found.get("symptoms")),
        "allergies": _text_list(found.get("allergies")),
        "currentMedications": _text_list(found.get("currentMedications")),
        "medicalHistory": _text_list(found.get("medicalHistory")),
        "redFlags": _text_list(found.get("redFlags")),
        "notes": _text_value(found.get("notes")),
    }
    return result if any(result.values()) else None


def _recording(value) -> dict | None:
    if not isinstance(value, dict):
        return None
    url, mime, name, size = (value.get(k) for k in ("url", "mimeType", "fileName", "sizeBytes"))
    url = url if isinstance(url, str) and url.startswith("/public/uploads/") and len(url) <= 500 \
        else None
    mime = mime if isinstance(mime, str) and len(mime) <= 120 else None
    name = name if isinstance(name, str) and len(name) <= 255 else None
    size = round(size) if isinstance(size, (int, float)) and not isinstance(size, bool) \
        and size >= 0 else None
    if not url or not mime or not name or size is None:
        return None
    return {"url": url, "mimeType": mime, "fileName": name, "sizeBytes": size}


def _debug(value) -> dict | None:
    if not isinstance(value, dict):
        return None
    generated = _text(value["generatedAt"]) if isinstance(value.get("generatedAt"), str) else None
    transcript = _text(value["transcript"]) if isinstance(value.get("transcript"), str) else None
    if not generated or not transcript:
        return None

    def named(item, key, otherwise):
        return item[key].strip() if isinstance(item.get(key), str) and item[key].strip() \
            else otherwise

    prompts = [
        {"provider": named(i, "provider", "unknown"), "model": named(i, "model", "unknown"),
         "purpose": named(i, "purpose", "prescription"), "label": named(i, "label", "prompt"),
         "userPrompt": i["userPrompt"].strip() if isinstance(i.get("userPrompt"), str) else ""}
        for i in value.get("prompts", []) if isinstance(i, dict)] \
        if isinstance(value.get("prompts"), list) else []
    context = value.get("patientClinicalContext")
    rag = value.get("ragContext")
    return {"generatedAt": generated, "transcript": transcript,
            "prompts": [p for p in prompts if p["userPrompt"]],
            "ragContext": rag if isinstance(rag, dict) else {},
            "patientClinicalContext": context if isinstance(context, dict) else None}


def _progress(value) -> int | float:
    return value if isinstance(value, (int, float)) and not isinstance(value, bool) else 0


def ai_state(dto: dict) -> dict | None:
    state = dto.get("aiState")
    if not state:
        return None
    transcript = trimmed_list(state.get("transcript"))
    payload = state.get("reportPayload")
    payload = payload if isinstance(payload, dict) else None
    recording, debug = _recording(state.get("recording")), _debug(state.get("requestDebug"))
    if dto.get("entryMode") != "ai":
        intake = _intake(payload)
        if not intake:
            return None
        return {"transcript": transcript, "suggestions": [],
                "reportReady": bool(state.get("reportReady")),
                "reportProgress": _progress(state.get("reportProgress")),
                "reportStep": _text(state.get("reportStep")),
                "aiReportSections": {**_boolean_map(state.get("aiReportSections")),
                                     "prePrescriptionIntake": True},
                "reportPayload": {"prePrescriptionIntake": intake},
                "recording": recording, "requestDebug": debug}
    suggestions = []
    for item in state.get("suggestions") or []:
        name = (item["medication"] or "").strip()
        if not name:
            continue
        suggestions.append({
            "medication": name, **{k: _text(item.get(k)) for k in (
                "type", "dosage", "frequency", "route", "duration", "instructions", "quantity",
                "refills")},
            "refillCount": item.get("refillCount"),
            "refillValidUntil": item.get("refillValidUntil"),
            "rawText": _text(item.get("rawText")), "timing": _text(item.get("timing")),
            "startFrom": _text(item.get("startFrom"))})
    return {"transcript": transcript, "suggestions": suggestions,
            "reportReady": bool(state.get("reportReady")),
            "reportProgress": _progress(state.get("reportProgress")),
            "reportStep": _text(state.get("reportStep")),
            "aiReportSections": _boolean_map(state.get("aiReportSections")),
            "reportPayload": payload, "recording": recording, "requestDebug": debug}


# -- pharmacy ----------------------------------------------------------------------------

def _link_to_pharmacy(conn: Connection, tenant: str, items: list[dict]) -> None:
    """Each line is tied to the pharmacy item it names; a line left unlinked is matched by name."""
    if not items:
        return
    offered = list(dict.fromkeys(i["medicineId"] for i in items if i["medicineId"]))
    valid = repo.valid_medicine_ids(conn, tenant, offered) if offered else set()
    unresolved = [i for i in items if not i["medicineId"] or i["medicineId"] not in valid]
    if not unresolved:
        return
    catalogue = repo.medicine_catalogue(conn, tenant)
    for item in unresolved:
        found = rules.match_medicine(item["medication"], item["dosage"], catalogue)
        item["medicineId"] = str(found["id"]) if found else None


def _dispensed_anything(conn: Connection, tenant: str, appointment_id: str) -> bool:
    given = sum(base._dispensed(conn, tenant, appointment_id).values())
    back = sum(base._returned(conn, tenant, appointment_id).values())
    return given - back > 0


# -- follow-up ---------------------------------------------------------------------------

def _message_date(day: str) -> str:
    when = date.fromisoformat(day)
    return f"{_WEEKDAYS[when.weekday()]}, {when.day} {_MONTHS[when.month - 1]}, {when.year}"


def _message_time(value: str | None) -> str:
    found = re.match(r"(\d{1,2}):(\d{2})", (value or "").strip())
    if not found:
        return value or ""
    hours = int(found[1])
    return f"{hours % 12 or 12}:{found[2]} {'PM' if hours >= 12 else 'AM'}"


def _follow_up_booked(engine: Engine, appointment_id: str) -> None:
    """sendFollowUpBooked: an in-app notice and whatever channels the clinic has switched on."""
    facts = portal_notices._facts(engine, appointment_id)
    if not facts:
        return
    title = f"{facts['clinic']} follow-up booked"
    message = (f"Your follow-up with {facts['doctorName']} is booked for"
               f" {_message_date(facts['day'])} at {_message_time(facts['start'])}.")
    portal_notices._in_app(engine, facts, appointment_id, title, message, "info",
                           "patient_follow_up_booked")
    staff_notice.send_for_event(engine, facts["tenant"], "follow_up_booked", title, message,
                                facts["email"], facts["phone"])


def _follow_up_status(previous_status, previous_date, next_date) -> str | None:
    if not next_date:
        return None
    if not previous_date:
        return "scheduled"
    if previous_date != next_date:
        return "rescheduled"
    return previous_status or "scheduled"


# -- the write ---------------------------------------------------------------------------

def _row_values(prescription: dict) -> dict:
    return {k: (json.dumps(v) if k in _JSON and v is not None else v)
            for k, v in prescription.items()}


def _write_prescription(conn: Connection, existing: dict | None, values: dict) -> str:
    if not existing:
        return repo.insert_prescription(conn, _row_values(values))

    def same(key, new):
        old = existing[key]
        if key == "followUpDate":
            return (str(old)[:10] if old else None) == new
        if key == "prescribedAt":
            return old == new
        return old == new

    changed = {k: v for k, v in values.items() if not same(k, v)}
    if changed:
        repo.update_prescription(conn, existing["id"], _row_values(changed))
    return str(existing["id"])


def _item_values(dto_item: dict, index: int) -> dict:
    return {
        "medication": dto_item["medication"].strip(), "medicineId": dto_item.get("medicineId"),
        **{k: _text(dto_item.get(k)) for k in (
            "type", "dosage", "frequency", "route", "duration", "timing", "startFrom",
            "instructions", "quantity", "refills")},
        "refillCount": dto_item.get("refillCount"),
        "refillValidUntil": dto_item.get("refillValidUntil"),
        "rawText": _text(dto_item.get("rawText")), "sortOrder": index}


def upsert(request: Request, user: User, appointment_id: str, dto: dict) -> dict:
    engine, tenant = request.app.state.engine, user.tenant_id
    with engine.connect() as conn:
        appointment = mapper.find(conn, tenant, appointment_id)
    writes.assert_consultation_open(appointment)
    writes.take_over_online_booking(request, user, appointment["id"])
    with engine.connect() as conn:
        existing = repo.find_prescription(conn, tenant, appointment["id"])

    follow_date = dto.get("followUpDate")
    values: dict = {
        "tenantId": tenant, "appointmentId": appointment["id"],
        "patientId": appointment["patientId"], "doctorId": appointment["doctorId"],
        "diagnosis": trimmed_list(dto.get("diagnosis")),
        "additionalNotes": _text(dto.get("additionalNotes")),
        "dietInclude": trimmed_list(dto.get("dietInclude")),
        "dietAvoid": trimmed_list(dto.get("dietAvoid")),
        "dietNotes": _text(dto.get("dietNotes")),
        "exercises": [{"activity": e["activity"].strip(), "detail": _text(e.get("detail"))}
                      for e in dto.get("exercises") or [] if e["activity"].strip()],
        "followUpDate": follow_date, "followUpTime": (dto.get("followUpTime") if follow_date
                                                       else None),
        "followUpCount": dto.get("followUpCount"),
        "followUpFrequency": dto.get("followUpFrequency"),
        "followUpTests": trimmed_list(dto.get("followUpTests")),
        "followUpMonitoring": trimmed_list(dto.get("followUpMonitoring")),
        "precautions": trimmed_list(dto.get("precautions")),
        "redFlags": trimmed_list(dto.get("redFlags")),
    }
    values["followUpStatus"] = _follow_up_status(
        existing["followUpStatus"] if existing else None,
        str(existing["followUpDate"])[:10] if existing and existing["followUpDate"] else None,
        follow_date)
    if dto.get("advisedProcedures") is not None:
        advised = normalise_advised(dto["advisedProcedures"])
        planned, instructions = _legacy(advised)
        values.update(advisedProcedures=advised, plannedProcedures=planned,
                      procedureInstructions=instructions)
    else:
        planned = trimmed_list(dto.get("plannedProcedures"))
        previous = {i["name"].lower(): i for i in (existing["advisedProcedures"] or [])} \
            if existing else {}
        values.update(
            plannedProcedures=planned, procedureInstructions=_text(dto.get("procedureInstructions")),
            advisedProcedures=normalise_advised(
                [previous.get(n.lower(), {"name": n}) for n in planned]))
    values.update(advice=_text(dto.get("advice")),
                  generalInstructions=_text(dto.get("generalInstructions")),
                  entryMode=dto.get("entryMode") or "smart", aiState=ai_state(dto))

    items = [_item_values(item, index) for index, item in enumerate(dto["items"])]
    items = [i for i in items if i["medication"]]
    try:
        with engine.connect() as conn:
            _link_to_pharmacy(conn, tenant, items)
    except Exception as error:
        logger.warning("Prescription lines not linked to pharmacy items: %s", type(error).__name__)

    status = "drafted" if dto.get("status") == "drafted" else "prescribed"
    if status == "drafted" and existing:
        with engine.connect() as conn:
            if _dispensed_anything(conn, tenant, appointment["id"]):
                raise bad_request(
                    "The pharmacy has already dispensed against this prescription, so it cannot go"
                    " back to a draft. Save the change as a signed prescription instead.")
    if existing:
        with engine.begin() as conn:
            repo.delete_items(conn, existing["id"])

    now = datetime.now(UTC)
    values["prescribedAt"] = now if status == "prescribed" else None
    values["prescribedByUserId"] = user.id if status == "prescribed" else None

    if follow_date:
        with engine.begin() as conn:
            source = extras._live(conn, tenant, appointment["id"])
            carried = {**(existing or {}), **values,
                       "followUpAppointmentId": existing["followUpAppointmentId"]
                       if existing else None}
            booked_before = extras._live(conn, tenant, carried["followUpAppointmentId"])
            booked = extras._book_follow_up(conn, tenant, source, carried)
            after = extras._live(conn, tenant, booked)
        values["followUpAppointmentId"] = booked
        moved = not booked_before or (booked_before["appointmentDate"], booked_before["startTime"]) \
            != (after["appointmentDate"], after["startTime"])
        if moved:
            try:
                _follow_up_booked(engine, booked)
            except Exception as error:
                logger.warning("Follow-up booking message for %s failed: %s", booked,
                               type(error).__name__)

    with engine.begin() as conn:
        saved = _write_prescription(conn, existing, values)
        for item in items:
            repo.insert_item(conn, item, saved)
        repo.set_prescription_status(conn, tenant, appointment["id"], status, values["prescribedAt"])

    dispensed = False
    if status == "prescribed":
        found = fulfilment.status_by_prescription(engine, [{"id": saved, "tenant": tenant}])
        dispensed = found.get(saved, {}).get("status") == "Dispensed"
        if dispensed:
            with engine.begin() as conn:
                repo.mark_dispensed(conn, tenant, appointment["id"])
        elif items:
            _notify_signed(engine, tenant, appointment["id"], len(items), user.id)
    with engine.connect() as conn:
        return reads.prescription(conn, user, appointment["id"])


def _notify_signed(engine: Engine, tenant: str, appointment_id: str, count: int,
                   actor: str) -> None:
    facts = notices._facts(engine, tenant, appointment_id)
    if not facts:
        return
    staff_notify.notify_staff(
        engine, tenant, "staff_prescription_received",
        title="New prescription to dispense",
        message=f"{facts['doctorName']} signed a prescription for {facts['patientName']}"
                f" ({count} {'medicine' if count == 1 else 'medicines'}).",
        entity_type="prescription_received", entity_id=facts["id"],
        permission_slugs=["tenant:pharmacy.dispensing:issue"], branch_id=facts["branchId"],
        actor_user_id=actor, action_label="Open Rx queue", action_url="/pharmacy/rx-queue")


def send(request: Request, user: User, appointment_id: str) -> dict:
    engine = request.app.state.engine
    with engine.connect() as conn:
        mapper.find(conn, user.tenant_id, appointment_id)
    facts = portal_notices._facts(engine, appointment_id)
    if facts:
        title = f"{facts['clinic']} prescription ready"
        message = f"Your prescription from {facts['doctorName']} is now available in your portal."
        portal_notices._in_app(engine, facts, appointment_id, title, message, "info",
                               "patient_prescription_ready")
        with engine.begin() as conn:  # the portal lists prescriptions on one page
            repo.set_prescription_notice_action(conn, facts, appointment_id)
        staff_notice.send_for_event(engine, facts["tenant"], "prescription_ready", title, message,
                                    facts["email"], facts["phone"])
    return {"appointmentId": appointment_id, "sent": True}

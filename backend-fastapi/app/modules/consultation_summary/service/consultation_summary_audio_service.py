"""AppointmentAiPrescriptionProcessingService: consultation audio to a structured AI state.

Gemini transcribes, Claude structures (Gemini is the structuring fallback). Provider calls go
through `providers.post`, the one function that leaves the machine. The RAG context
comes from app.modules.ai_rag; with no embedding service the prompts carry the empty context
NestJS sends when retrieval finds nothing.
"""

import base64
import json
import logging
import os
import re
import time
import uuid
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

from fastapi import Request

from app.core import ipd_second as db
from app.common.guards.auth import User
from app.common.filters.errors import ApiError, bad_request, not_found
from app.modules.ai_usage.service.ai_usage_record_service import record_usage
from app.modules.consultation_summary.repository import consultation_summary_repository as repo
from app.modules.appointments.service import appointments_slots_service as slots
from app.modules.ipd_ai.service import ipd_ai_providers_service as providers
from app.modules.ipd_ai.service.ipd_ai_providers_service import HttpFailure

logger = logging.getLogger("klinivate")

MAX_AUDIO_BYTES = 14 * 1024 * 1024
MAX_AUDIO_MB = 14
DEFAULT_FALLBACKS = ["gemini-2.5-flash-lite", "gemini-2.0-flash", "gemini-2.0-flash-lite"]
TRANSIENT = {429, 500, 502, 503, 504}
GEMINI = "https://generativelanguage.googleapis.com"
FAILED = "Unable to process consultation audio"
MIME_EXTENSIONS = {
    "audio/webm": ".webm", "video/webm": ".webm", "audio/wav": ".wav", "audio/x-wav": ".wav",
    "audio/mpeg": ".mp3", "audio/mp3": ".mp3", "audio/mp4": ".mp4", "audio/x-m4a": ".m4a",
    "audio/aac": ".aac", "audio/ogg": ".ogg", "audio/flac": ".flac", "audio/x-flac": ".flac"}
TRANSCRIPTION_PROMPT = "\n".join([
    "You are a medical transcriptionist. Transcribe the following doctor-patient consultation"
    " verbatim.",
    "Format rules:",
    '- Label each speaker as "Doctor:" or "Patient:" at the start of every turn.',
    '- If a speaker cannot be identified, use "Speaker:".',
    "- Preserve all medical terms, drug names, dosages, and numbers exactly as spoken.",
    "- Do not summarize, paraphrase, interpret, or add any commentary.",
    "Language rules:",
    "- CRITICAL: Always write in Latin/Roman script only. Never use Devanagari (Hindi) script"
    " under any circumstances.",
    "- If the audio is in Hindi or code-mixed Hindi-English (Hinglish), transcribe phonetically"
    ' in Latin script (e.g., "Aapko kal wapas aana hai" not "आपको कल वापस आना है").',
    "- If the audio is in English only, transcribe in English.",
    "- Do not translate between languages. Transcribe words as they were spoken.",
    "Output: Return only the transcript. No preamble, no notes, no headers."])

_SUGGESTION = {
    "medication": "string", "type": "string|null", "dosage": "string|null",
    "frequency": "string|null", "route": "string|null", "duration": "string|null",
    "instructions": "string|null", "quantity": "string|null", "refills": "string|null",
    "rawText": "string|null", "timing": "string|null", "startFrom": "string|null"}
_SECTIONS = {key: True for key in (
    "chiefComplaint", "allergies", "symptoms", "clinicalNotes", "diagnosis", "vitals",
    "medications", "labOrders", "procedures", "diet", "exercise", "followUp", "precautions")}
_VITALS = {"bp": "systolic/diastolic|null", "pulse": "number|null", "temperature": "number|null",
           "spo2": "number|null", "weight": "number|null", "height": "number|null",
           "respiratoryRate": "number|null"}
_PAYLOAD_TYPED = {
    "consultationDraft": {
        "chiefComplaint": "string|null", "symptoms": ["string"], "allergies": ["string"],
        "clinicalNotes": "string|null",
        "diagnosis": [{"code": "string|null", "name": "string", "type": "Primary|Secondary|string"}],
        "labOrders": ["string"], "procedures": ["string"], "history": "string|null",
        "examination": "string|null", "vitals": _VITALS, "advice": "string|null",
        "generalInstructions": "string|null",
        "followUp": {"nextVisit": "YYYY-MM-DD|string", "time": "HH:mm|string",
                     "count": "number|null", "frequency": "daily|weekly|monthly|null",
                     "notes": "string|null"}},
    "allergiesIdentified": [{"name": "string", "severity": "string", "source": "string"}],
    "symptomsDetected": [{"symptom": "string|null", "severity": "string", "duration": "string",
                          "relatedTo": "string"}],
    "vitalsAssessment": [{"parameter": "string", "value": "string", "unit": "string",
                          "status": "string", "note": "string"}],
    "diagnosisSummary": [{"code": "string", "name": "string", "confidence": 0.9,
                          "type": "string"}],
    "medications": [{"name": "string", "dosage": "string", "route": "string",
                     "frequency": "string", "duration": "string", "timing": "string",
                     "purpose": "string", "warnings": ["string"]}],
    "dietRecommendations": [{"category": "string", "items": ["string"], "avoid": ["string"],
                             "notes": "string|null"}],
    "exerciseRecommendations": [{"activity": "string", "frequency": "string",
                                 "duration": "string", "intensity": "string",
                                 "precaution": "string"}],
    "followUp": {"nextVisit": "string", "time": "HH:mm|string", "tests": ["string"],
                 "monitoring": ["string"], "redFlags": ["string"]},
    "precautions": [{"category": "string", "items": ["string"]}]}
_PAYLOAD_EMPTY = {
    "consultationDraft": {
        "chiefComplaint": "", "symptoms": [], "allergies": [], "clinicalNotes": "",
        "diagnosis": [], "labOrders": [], "procedures": [], "history": "", "examination": "",
        "vitals": {"bp": "", "pulse": None, "temperature": None, "spo2": None, "weight": None,
                   "height": None, "respiratoryRate": None},
        "advice": "", "generalInstructions": "",
        "followUp": {"nextVisit": "", "time": "", "count": None, "frequency": None,
                     "notes": ""}},
    "allergiesIdentified": [], "symptomsDetected": [], "vitalsAssessment": [],
    "diagnosisSummary": [], "medications": [], "dietRecommendations": [],
    "exerciseRecommendations": [],
    "followUp": {"nextVisit": "", "time": "", "tests": [], "monitoring": [], "redFlags": []},
    "precautions": []}


def _schema(typed: bool) -> str:
    return json.dumps({
        "transcript": ["Doctor: ...", "Patient: ..."], "suggestions": [_SUGGESTION],
        "reportReady": True, "reportProgress": 100, "reportStep": "Completed",
        "aiReportSections": _SECTIONS,
        "reportPayload": _PAYLOAD_TYPED if typed else _PAYLOAD_EMPTY}, indent=2,
        ensure_ascii=False)


_FILL = ("Fill reportPayload.consultationDraft from what is actually said: history (past illness,"
         " family, medication history), examination findings, vitals with numbers only as spoken"
         ' (bp as "120/80"; temperature in °F unless °C is said), advice and generalInstructions'
         " given to the patient, and follow-up count/frequency when the doctor asks for repeat"
         " visits. Never guess a vital or a finding that was not said - leave it null or empty.")
_TIMING = ('For each suggestion, timing is when to take it relative to food or day (e.g. "After'
           ' meal", "Before sleep") and startFrom is when to begin (e.g. "Day 1", "Day 3"), only'
           " if said.")
_FOLLOW_DATE = ("For follow-up, reportPayload.followUp.nextVisit MUST be a valid ISO 8601 date"
                " string in YYYY-MM-DD format.")
_FOLLOW_TIME = ("For follow-up time, reportPayload.followUp.time and"
                " reportPayload.consultationDraft.followUp.time MUST be in HH:mm format.")
_INTAKE_SCHEMA = {
    "transcript": ["Doctor: ...", "Patient: ..."], "suggestions": [], "reportReady": True,
    "reportProgress": 100, "reportStep": "Completed",
    "aiReportSections": {"prePrescriptionIntake": True, "symptoms": True, "allergies": True,
                         "history": True, "redFlags": True},
    "reportPayload": {"prePrescriptionIntake": {
        "chiefComplaint": "string|null", "problemSummary": "string|null",
        "symptoms": ["string"], "allergies": ["string"], "currentMedications": ["string"],
        "medicalHistory": ["string"], "redFlags": ["string"], "notes": "string|null"}}}


# -- the upload ----------------------------------------------------------------------------

def _extension(name: str | None, mime: str) -> str:
    ext = os.path.splitext((name or "").strip())[1].lower()
    if ext and re.fullmatch(r"[a-z0-9.]{2,10}", ext):
        return ext
    return MIME_EXTENSIONS.get(mime, ".webm")


def persist_recording(tenant: str, appointment_id: str, name: str | None, mime: str,
                      data: bytes) -> dict:
    file_name = f"{appointment_id}-{uuid.uuid4()}{_extension(name, mime)}"
    folder = Path.cwd() / "public" / tenant / "uploads" / "consultations" / "ai-prescriptions"
    folder.mkdir(parents=True, exist_ok=True)
    (folder / file_name).write_bytes(data)
    return {"url": f"/public/uploads/consultations/ai-prescriptions/{file_name}",
            "mimeType": mime, "fileName": file_name, "sizeBytes": len(data)}


def _normalize_mime(mime: str) -> str:
    if mime in ("audio/mp3", "audio/x-mp3", "audio/x-mpeg", "audio/mpeg3", "audio/x-mpeg-3",
                "audio/mpga"):
        return "audio/mpeg"
    if mime == "audio/m4a":
        return "audio/x-m4a"
    if mime in ("audio/wave", "audio/x-wav"):
        return "audio/wav"
    return mime


# -- provider config -----------------------------------------------------------------------

def _gemini_structured_model(engine) -> str:
    try:
        with engine.connect() as conn:
            row = repo.gemini_structured_model_row(conn)
    except Exception:
        row = None
    return str((row or {}).get("geminiStructuredModel") or "").strip() \
        or os.environ.get("GEMINI_STRUCTURED_MODEL", "").strip()


def _text_of_gemini(parsed: dict) -> str:
    return "\n".join(
        part["text"] if isinstance(part.get("text"), str) else ""
        for candidate in parsed.get("candidates") or []
        for part in (candidate.get("content") or {}).get("parts") or []).strip()


class _Usage:
    """The fields every ai_prescription usage event shares, plus the call that records one."""

    def __init__(self, engine, user: User, request: Request, appointment_id: str, patient: str,
                 mime: str, size: int):
        self.engine = engine
        self.common = {
            "tenantId": user.tenant_id, "userId": user.id, "userType": user.type,
            "requestId": request.headers.get("x-request-id"), "feature": "ai_prescription",
            "sourceModule": "appointments", "sourceEntityType": "appointment",
            "sourceEntityId": appointment_id, "appointmentId": appointment_id,
            "patientId": patient, "fileMimeType": mime, "fileSizeBytes": size}

    def record(self, started: datetime, **fields) -> None:
        record_usage(self.engine, {**self.common, "startedAt": started,
                                   "completedAt": datetime.now(UTC), **fields})

    def gemini(self, started, status, model, version, purpose, metadata=None, retry=0,
               code=None, category=None) -> None:
        metadata = metadata or {}
        self.record(started, provider="gemini", model=model, apiVersion=version,
                    operation="generateContent", purpose=purpose, status=status,
                    inputTokens=metadata.get("promptTokenCount") or 0,
                    outputTokens=metadata.get("candidatesTokenCount") or 0,
                    totalTokens=metadata.get("totalTokenCount") or 0,
                    cachedInputTokens=metadata.get("cachedContentTokenCount") or 0,
                    retryAttempt=retry, errorCode=code, errorCategory=category)


# -- transcription -------------------------------------------------------------------------

def request_transcript(settings: dict, usage: _Usage, data: bytes, mime: str) -> str:
    if not settings["geminiKey"]:
        raise ApiError(500, "Gemini transcription service is not configured")
    configured = [m.strip() for m in settings["fallbacks"].split(",") if m.strip()]
    models = list(dict.fromkeys([settings["transcribeModel"] or "gemini-2.5-flash",
                                 *(configured or DEFAULT_FALLBACKS), "gemini-2.5-flash"]))
    version = settings["geminiVersion"] or "v1beta"
    attempts = max(1, providers._leading_int(settings["attempts"] or "2", 2))
    body = {"contents": [{"role": "user", "parts": [
        {"text": TRANSCRIPTION_PROMPT},
        {"inlineData": {"mimeType": mime, "data": base64.b64encode(data).decode()}}]}],
        "generationConfig": {"temperature": 0, "responseMimeType": "text/plain"}}
    last = "No compatible Gemini model available"
    for index, model in enumerate(models):
        for attempt in range(1, attempts + 1):
            started = datetime.now(UTC)
            retry = index * attempts + attempt - 1
            try:
                raw = providers.post(f"{GEMINI}/{version}/models/{model}:generateContent",
                                     {"x-goog-api-key": settings["geminiKey"]}, body)
            except HttpFailure as failure:
                last = f"Gemini transcription failed: {failure.status} {failure.body}"
                lower = failure.body.lower()
                missing = failure.status == 404 and (
                    "not found" in lower or "listmodels" in lower
                    or "supported for generatecontent" in lower)
                transient = failure.status in TRANSIENT
                usage.gemini(started, "failed", model, version, "appointment_transcription",
                             retry=retry, code=str(failure.status),
                             category="model_unavailable" if missing
                             else "transient_provider_error" if transient else "provider_error")
                if transient and attempt < attempts:
                    time.sleep(0.25 * attempt)
                    continue
                if missing or transient:
                    break
                logger.error("Gemini transcription failed: %s", last)
                raise ApiError(500, "Internal server error") from None
            parsed = json.loads(raw)
            transcript = _text_of_gemini(parsed)
            if not transcript:
                last = "Gemini returned empty transcript."
                usage.gemini(started, "failed", model, version, "appointment_transcription",
                             parsed.get("usageMetadata"), retry, "EMPTY_TRANSCRIPT",
                             "empty_response")
                if attempt < attempts:
                    time.sleep(0.25 * attempt)
                continue
            usage.gemini(started, "success", model, version, "appointment_transcription",
                         parsed.get("usageMetadata"), retry)
            return transcript
    logger.error("Gemini transcription failed: %s", last)
    raise ApiError(502, FAILED)


# -- claude --------------------------------------------------------------------------------

def _claude(settings: dict, usage: _Usage, model: str, tokens: int, prompt: str, purpose: str,
            retry: int) -> str:
    started = datetime.now(UTC)
    try:
        reply = json.loads(providers.post(
            "https://api.anthropic.com/v1/messages",
            {"x-api-key": settings["anthropicKey"], "anthropic-version": "2023-06-01"},
            {"model": model, "max_tokens": tokens,
             "messages": [{"role": "user", "content": [{"type": "text", "text": prompt}]}]}))
    except (HttpFailure, OSError, ValueError) as error:
        usage.record(started, provider="anthropic", model=model, operation="messages.create",
                     purpose=purpose, status="failed", retryAttempt=retry,
                     errorCode=type(error).__name__, errorCategory="provider_error")
        if isinstance(error, HttpFailure):
            error.args = (error.body,)
        raise
    used = reply.get("usage") or {}
    inputs, outputs = used.get("input_tokens") or 0, used.get("output_tokens") or 0
    usage.record(started, provider="anthropic", model=model, operation="messages.create",
                 purpose=purpose, status="success", inputTokens=inputs, outputTokens=outputs,
                 totalTokens=inputs + outputs,
                 cachedInputTokens=used.get("cache_read_input_tokens") or 0, retryAttempt=retry)
    return "\n".join(
        block["text"] if isinstance(block, dict) and block.get("type") == "text"
        and isinstance(block.get("text"), str) else ""
        for block in reply.get("content") or []).strip()


def extract_json(text: str):
    trimmed = (text or "").strip()
    if not trimmed:
        return None
    fenced = re.search(r"```(?:json)?\s*([\s\S]*?)```", trimmed, re.I)
    candidate = (fenced[1].strip() if fenced and fenced[1].strip() else trimmed)
    first, last = candidate.find("{"), candidate.rfind("}")
    payload = candidate[first:last + 1] if first != -1 and last >= first else candidate
    try:
        return json.loads(payload)
    except ValueError:
        return None


def _unsupported_audio(error: Exception) -> bool:
    message = str(error).lower()
    return ("input tag 'input_audio'" in message
            or ("document.source.base64.media_type" in message and "application/pdf" in message)
            or ("invalid_request_error" in message and "input should be" in message
                and "application/pdf" in message))


# -- prompt contexts -----------------------------------------------------------------------

def _clean(value) -> str | None:
    if not isinstance(value, str):
        return None
    value = value.strip()
    return value[:160] if value else None


def _clean_list(values) -> list[str]:
    return [c for c in (_clean(v) for v in values) if c] if isinstance(values, list) else []


def _unique(values: list[str]) -> list[str]:
    seen, out = set(), []
    for value in values:
        if value.lower() not in seen:
            seen.add(value.lower())
            out.append(value)
    return out


def _age(born) -> int | None:
    if not born:
        return None
    try:
        born = born if isinstance(born, date) else date.fromisoformat(str(born)[:10])
    except ValueError:
        return None
    today = datetime.now(UTC).date()
    age = today.year - born.year - ((today.month, today.day) < (born.month, born.day))
    return age if 0 <= age < 130 else None


def _joined(parts: list) -> str | None:
    parts = [p for p in parts if p]
    return ", ".join(parts) if parts else None


def patient_context(engine, tenant: str, patient: str) -> dict | None:
    try:
        with engine.connect() as conn:
            found = repo.patient_record(conn, patient)
            if not found:
                return None
            rx = repo.recent_prescriptions(conn, tenant, patient)
            vitals = repo.recent_vitals(conn, tenant, patient)
    except Exception as error:
        logger.warning("Patient clinical context skipped: %s", type(error).__name__)
        return None

    def medication(row):
        name = _clean(row["medication"])
        return " ".join(p for p in (name, _clean(row["dosage"]), _clean(row["frequency"]))
                        if p) if name else None

    def vital(row):
        return _joined([
            f"date {row['appointmentDate']}" if row["appointmentDate"] else None,
            f"BP {row['bp']}" if row["bp"] else None,
            f"pulse {row['pulse']}" if row["pulse"] is not None else None,
            f"temp {row['temp']}" if row["temp"] is not None else None,
            f"SpO2 {row['spo2']}%" if row["spo2"] is not None else None,
            f"weight {row['weight']}kg" if row["weight"] is not None else None])

    def visit(row):
        diagnosis = ", ".join(_clean_list(row["diagnosis"]))
        reason, notes = _clean(row["reason"]), _clean(row["additionalNotes"])
        return _joined([
            f"date {row['appointmentDate']}" if row["appointmentDate"] else None,
            f"reason {reason}" if reason else None,
            f"diagnosis {diagnosis}" if diagnosis else None,
            f"notes {notes}" if notes else None])

    return {
        "age": _age(found["dateOfBirth"]), "sex": _clean(found["gender"]),
        "bloodGroup": _clean(found["bloodGroup"]),
        "allergies": _clean_list(found["allergies"])[:8],
        "activeConditions": _unique([*_clean_list(found["medicalHistory"]),
                                     *(d for r in rx for d in _clean_list(r["diagnosis"]))])[:10],
        "currentMedications": _unique([*_clean_list(found["currentMedications"]),
                                       *(m for m in (medication(r) for r in rx) if m)])[:12],
        "recentVitals": [v for v in (vital(r) for r in vitals) if v],
        "recentVisits": _unique([v for v in (visit(r) for r in rx) if v])[:5]}


def _list_text(values: list) -> str:
    return "; ".join(values) if values else "none documented"


def format_patient(context: dict | None) -> str:
    if not context:
        return "Patient clinical context: none available."
    return "\n".join([
        "Patient clinical context from tenant-scoped records:",
        "Use this as background only. Do not output patient identifiers. Prefer transcript for"
        " current-visit facts and keep final decisions for doctor review.",
        f"Age: {'unknown' if context['age'] is None else context['age']}",
        f"Sex: {context['sex'] or 'unknown'}",
        f"Blood group: {context['bloodGroup'] or 'unknown'}",
        f"Known allergies: {_list_text(context['allergies'])}",
        f"Active conditions: {_list_text(context['activeConditions'])}",
        f"Current/recent medications: {_list_text(context['currentMedications'])}",
        f"Recent vitals: {_list_text(context['recentVitals'])}",
        f"Recent visits: {_list_text(context['recentVisits'])}"])


def _iso(value) -> str:
    return str(value)[:10]


def followup_context(engine, tenant: str, scope: dict) -> dict | None:
    if not scope["branchId"]:
        return None
    try:
        today = datetime.now(UTC).date()
        start = today + timedelta(days=1)
        end = start + timedelta(days=29)
        with engine.connect() as conn:
            sessions = repo.schedule_sessions(conn, tenant, scope)
            if not sessions:
                return None
            breaks: dict = {}
            for row in repo.session_breaks(
                    conn, "{" + ",".join(str(s["scheduleSessionId"]) for s in sessions) + "}"):
                breaks.setdefault(str(row["sessionId"]), []).append(row)
            booked: dict = {}
            for row in repo.booked_slots(conn, tenant, scope["doctorId"], start.isoformat(),
                                         end.isoformat()):
                booked.setdefault(_iso(row["appointmentDate"]), []).append(
                    (_minutes(row["startTime"]), _minutes(row["endTime"])))
            leaves = repo.leave_requests(conn, tenant, scope["doctorId"], start.isoformat(),
                                         end.isoformat())
            unavailable: set = set()
            for leave in leaves:
                low = max(_iso(leave["startDate"]), start.isoformat())
                high = min(_iso(leave["endDate"]), end.isoformat())
                if low > high:
                    continue
                day = date.fromisoformat(low)
                while day <= date.fromisoformat(high):
                    unavailable.add(day.isoformat())
                    day += timedelta(days=1)
            found = []
            for offset in range(30):
                iso = (start + timedelta(days=offset)).isoformat()
                if iso in unavailable:
                    continue
                name = slots.day_name(iso)
                day_sessions = [
                    s for s in sessions if s["day"] == name and slots.runs_on(
                        s["frequency"], iso,
                        s["scheduleCreatedAt"].date().isoformat()
                        if s["scheduleCreatedAt"] else None)]
                if not day_sessions:
                    continue
                if slots.clinic_closed(conn, tenant, scope["branchId"], iso):
                    unavailable.add(iso)
                    continue
                taken = booked.get(iso, [])
                for session in day_sessions:
                    length, cap = int(session["slotDuration"]), int(session["maxPatientsPerSlot"])
                    if length <= 0 or cap <= 0:
                        continue
                    current, close = _minutes(session["startTime"]), _minutes(session["endTime"])
                    while current + length <= close:
                        slot_end = current + length
                        if not slots._break_hit(current, slot_end,
                                                breaks.get(str(session["scheduleSessionId"]), [])):
                            free = cap - sum(1 for a, b in taken if current < b and slot_end > a)
                            if free > 0:
                                found.append({"date": iso, "day": name,
                                              "startTime": _time(current),
                                              "endTime": _time(slot_end), "availableCount": free})
                        current += length
        return {"doctorId": str(scope["doctorId"]), "branchId": str(scope["branchId"]),
                "departmentId": str(scope["departmentId"]), "visitType": scope["visitType"],
                "windowStart": start.isoformat(), "windowEnd": end.isoformat(),
                "unavailableDates": sorted(unavailable), "slots": found[:80]}
    except Exception as error:
        logger.warning("Follow-up availability context skipped: %s", type(error).__name__)
        return None


def _minutes(value) -> int:
    hours, minutes = str(value).split(":")[:2]
    return int(hours) * 60 + int(minutes)


def _time(value: int) -> str:
    return f"{value // 60:02d}:{value % 60:02d}"


def format_followup(context: dict | None) -> str:
    if not context or not context["slots"]:
        return "Available follow-up slots: none available in the next 30 days."
    grouped: dict = {}
    for slot in context["slots"]:
        grouped.setdefault(f"{slot['date']} {slot['day']}", []).append(slot)
    excluded = (f"Dates excluded (doctor on leave or clinic closed): "
                f"{', '.join(context['unavailableDates'])}."
                if context["unavailableDates"]
                else "Dates excluded (doctor on leave or clinic closed): none.")
    return "\n".join([
        f"Available follow-up slots for the same doctor, branch, and {context['visitType']} visit"
        f" ({context['windowStart']} to {context['windowEnd']}):", excluded,
        *(f"- {label}: " + ", ".join(f"{s['startTime']}-{s['endTime']}" for s in items[:8])
          for label, items in grouped.items()),
        "If setting a follow-up, choose nextVisit and time only from these available slots. If"
        " the requested timing is unavailable, choose the nearest later available slot."])


def _record(value) -> dict | None:
    return value if isinstance(value, dict) else None


def _clean_date(value) -> str | None:
    return value.strip() if isinstance(value, str) and re.fullmatch(
        r"\d{4}-\d{2}-\d{2}", value.strip()) else None


def _clean_time(value) -> str | None:
    return value.strip() if isinstance(value, str) and re.fullmatch(
        r"\d{2}:\d{2}", value.strip()) else None


def apply_followup(result, context: dict | None):
    if not context or not context["slots"] or not isinstance(result, dict):
        return result
    payload = _record(result.get("reportPayload"))
    if payload is None:
        return result
    draft = _record(payload.get("consultationDraft"))
    draft_follow = _record(draft.get("followUp")) if draft else None
    payload_follow = _record(payload.get("followUp"))
    date_ = _clean_date((draft_follow or {}).get("nextVisit")) \
        or _clean_date((payload_follow or {}).get("nextVisit"))
    time_ = _clean_time((draft_follow or {}).get("time")) \
        or _clean_time((payload_follow or {}).get("time"))
    if not date_ and not time_:
        return result
    ordered = sorted(context["slots"], key=lambda s: f"{s['date']}T{s['startTime']}")
    target = f"{date_ or ordered[0]['date']}T{time_ or '00:00'}"
    chosen = next((s for s in ordered if f"{s['date']}T{s['startTime']}" >= target), ordered[-1])
    for follow in (draft_follow, payload_follow):
        if follow is not None:
            follow["nextVisit"], follow["time"] = chosen["date"], chosen["startTime"]
    return result


# -- normalising the model's reply ---------------------------------------------------------

def _lines(transcript: str | None) -> list[str]:
    if not transcript:
        return []
    return [line.strip() for line in transcript.split("\n") if line.strip()][:500]


def _text(value) -> str | None:
    return value.strip() or None if isinstance(value, str) else None


def _text_array(value) -> list[str]:
    return [i.strip() for i in value if isinstance(i, str) and i.strip()][:50] \
        if isinstance(value, list) else []


def _nullable_str(value) -> bool:
    return value is None or isinstance(value, str)


def parse_state(value) -> dict | None:
    """AI_STATE_SCHEMA.safeParse: the cleaned object, or None when it does not fit."""
    if not isinstance(value, dict):
        return None
    transcript = value.get("transcript", [])
    suggestions = value.get("suggestions", [])
    if not isinstance(transcript, list) or not all(isinstance(t, str) for t in transcript):
        return None
    if not isinstance(suggestions, list):
        return None
    cleaned = []
    for item in suggestions:
        if not isinstance(item, dict) or not isinstance(item.get("medication", ""), str):
            return None
        if not all(_nullable_str(item.get(k)) for k in _SUGGESTION if k != "medication"):
            return None
        cleaned.append(item)
    ready, progress = value.get("reportReady"), value.get("reportProgress")
    if ready is not None and not isinstance(ready, bool):
        return None
    if progress is not None and (isinstance(progress, bool) or not isinstance(progress, int)
                                 or not 0 <= progress <= 100):
        return None
    sections, payload = value.get("aiReportSections"), value.get("reportPayload")
    if not _nullable_str(value.get("reportStep")):
        return None
    if sections is not None and not (isinstance(sections, dict) and all(
            isinstance(v, bool) for v in sections.values())):
        return None
    if payload is not None and not isinstance(payload, dict):
        return None
    return {"transcript": transcript, "suggestions": cleaned, "reportReady": ready,
            "reportProgress": progress, "reportStep": value.get("reportStep"),
            "aiReportSections": sections, "reportPayload": payload}


def normalize_state(value, raw: str) -> dict:
    fallback = _lines(raw)
    parsed = parse_state(value)
    if parsed is None:
        return {"transcript": fallback, "suggestions": [], "reportReady": False,
                "reportProgress": 0, "reportStep": None, "aiReportSections": {},
                "reportPayload": None, "recording": None, "requestDebug": None}
    suggestions = [
        {"medication": (item.get("medication") or "").strip(),
         **{k: _text(item.get(k)) for k in _SUGGESTION if k != "medication"}}
        for item in parsed["suggestions"]]
    payload = parsed["reportPayload"]
    ready = parsed["reportReady"]
    return {
        "transcript": fallback or [t.strip() for t in parsed["transcript"] if t.strip()],
        "suggestions": [s for s in suggestions if s["medication"]],
        "reportReady": ready if ready is not None else bool(payload),
        "reportProgress": parsed["reportProgress"] or 0,
        "reportStep": _text(parsed["reportStep"]),
        "aiReportSections": parsed["aiReportSections"] or {},
        "reportPayload": payload if payload else None,
        "recording": None, "requestDebug": None}


def _intake_fields(value, fallback: list[str]) -> dict:
    ok = isinstance(value, dict) and all(
        _nullable_str(value.get(k)) for k in ("chiefComplaint", "problemSummary", "notes")) \
        and all(isinstance(value.get(k, []), list) and all(
            isinstance(i, str) for i in value.get(k, []))
            for k in ("symptoms", "allergies", "currentMedications", "medicalHistory",
                      "redFlags"))
    source = value if ok else {"notes": "\n".join(fallback) or None}
    return {"chiefComplaint": _text(source.get("chiefComplaint")),
            "problemSummary": _text(source.get("problemSummary")),
            "symptoms": _text_array(source.get("symptoms")),
            "allergies": _text_array(source.get("allergies")),
            "currentMedications": _text_array(source.get("currentMedications")),
            "medicalHistory": _text_array(source.get("medicalHistory")),
            "redFlags": _text_array(source.get("redFlags")),
            "notes": _text(source.get("notes"))}


def normalize_intake(value, raw: str) -> dict:
    fallback = _lines(raw)
    parsed = parse_state(value)
    source = value if isinstance(value, dict) else {}
    payload = parsed["reportPayload"] if parsed and parsed["reportPayload"] else (
        source["reportPayload"] if isinstance(source.get("reportPayload"), dict) else {})
    intake = _intake_fields(payload.get("prePrescriptionIntake"), fallback)
    ok = parsed is not None
    step = _text(parsed["reportStep"]) if ok else None
    return {
        "transcript": fallback or ([t.strip() for t in parsed["transcript"] if t.strip()]
                                   if ok else []),
        "suggestions": [],
        "reportReady": (parsed["reportReady"] if parsed["reportReady"] is not None else True)
        if ok else True,
        "reportProgress": (parsed["reportProgress"] if parsed["reportProgress"] is not None
                           else 100) if ok else 0,
        "reportStep": step or "Completed",
        "aiReportSections": {**((parsed["aiReportSections"] or {}) if ok else {}),
                             "prePrescriptionIntake": True},
        "reportPayload": {**payload, "prePrescriptionIntake": intake},
        "recording": None, "requestDebug": None}


def _stub(lines: list[str], step: str, sections: dict | None = None,
          payload: dict | None = None, ready: bool = False) -> dict:
    return {"transcript": lines, "suggestions": [], "reportReady": ready, "reportProgress": 0,
            "reportStep": step, "aiReportSections": sections or {}, "reportPayload": payload}


# -- structuring ---------------------------------------------------------------------------

def _rag_context(usage: "_Usage", transcript: str) -> dict:
    """Nearest master records for the transcript; the empty context when RAG is off."""
    from app.modules.ai_rag.service import ai_rag_context_service as rag_context

    c = getattr(usage, "common", None)
    if not c or getattr(usage, "engine", None) is None:
        return rag_context.empty_context()
    return rag_context.get_context(
        usage.engine, c["tenantId"], transcript, user_id=c["userId"], user_type=c["userType"],
        request_id=c["requestId"], appointment_id=c["appointmentId"], patient_id=c["patientId"])


def _debug(transcript: str, patient, follow, rag_context: dict | None = None) -> dict:
    return {"generatedAt": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%S.%f")[:-3] + "Z",
            "transcript": transcript, "prompts": [],
            "ragContext": rag_context or {k: [] for k in (
                "chief_complaint", "symptom", "allergy", "diagnosis", "lab_test", "procedure",
                "follow_up_instruction")},
            "patientClinicalContext": patient, "followUpAvailabilityContext": follow}


def _prescription_prompt(first: bool, today: str, rag: str, patient: str, follow: str,
                         transcript: str) -> str:
    head = ["Transform the consultation transcript into structured prescription JSON.",
            "No markdown, no explanations, no extra keys."] if first else [
        "Return ONLY valid JSON. No markdown, no code fences, no commentary."]
    return "\n".join([
        *head, f"Current date (ISO): {today}.", _FOLLOW_DATE, _FOLLOW_TIME,
        *(["Infer nextVisit from transcript timing cues (e.g., \"after 7 days\").",
           "Use exactly this schema:"] if first
          else ["Use exactly this schema and fill available fields from transcript:"]),
        _schema(first), "reportPayload is mandatory and must not be an empty object.", _FILL,
        _TIMING,
        *(["", "reportPayload.consultationDraft is mandatory. Extract chief complaint, symptoms,"
           " allergies, clinical notes, diagnosis, lab orders, procedures, prescriptions, and"
           " follow-up from the transcript.",
           "For labOrders and procedures, return names exactly as spoken or as matched from RAG"
           " context. Do not invent unavailable IDs.",
           "If transcript lacks a section, return an empty array or safe default for that"
           " section."] if first else
          ["", "reportPayload.consultationDraft is mandatory and must contain the consultation"
           " screen draft fields."]),
        rag, patient, follow, "Transcript:", transcript[:60000]])


def structure_prescription(engine, settings: dict, usage: _Usage, transcript: str,
                           patient: dict | None, follow: dict | None) -> tuple:
    if not settings["anthropicKey"]:
        raise ApiError(500, "AI prescription service is not configured")
    model = settings["anthropicModel"] or "claude-sonnet-4-5"
    tokens = max(1024, providers._leading_int(settings["maxTokens"] or "4096", 4096))
    today = datetime.now(UTC).date().isoformat()
    from app.modules.ai_rag.service import ai_rag_context_service as rag_context

    rag_found = _rag_context(usage, transcript)
    rag = rag_context.prompt_section(rag_found)
    patient_text, follow_text = format_patient(patient), format_followup(follow)
    debug = _debug(transcript, patient, follow, rag_found)
    base = _prescription_prompt(True, today, rag, patient_text, follow_text, transcript)
    debug["prompts"].append({"provider": "claude", "model": model, "purpose": "prescription",
                             "label": "structured_prescription", "userPrompt": base})
    try:
        parsed = extract_json(_claude(settings, usage, model, tokens, base,
                                      "appointment_prescription", 0))
        if parsed is None:
            logger.warning("Claude returned non-JSON content. Retrying with strict JSON prompt.")
            retry = _prescription_prompt(False, today, rag, patient_text, follow_text,
                                         transcript)
            second = _claude(settings, usage, model, tokens, retry,
                             "appointment_prescription", 1)
            debug["prompts"].append({"provider": "claude", "model": model,
                                     "purpose": "prescription", "label": "strict_json_retry",
                                     "userPrompt": retry})
            parsed = extract_json(second)
            if parsed is None:
                fallback, prompts = gemini_structured(engine, settings, usage, transcript,
                                                      patient, follow)
                debug["prompts"].extend(prompts)
                if fallback:
                    return fallback, debug
                return _stub(_lines(transcript),
                             "Structured AI output unavailable. Transcript captured; retry"
                             " processing."), debug
        return parsed, debug
    except (HttpFailure, OSError, ValueError) as error:
        if _unsupported_audio(error):
            return _stub([], "Audio transcription is unavailable for the configured AI provider."
                             " Configure an STT-capable provider."), debug
        logger.error("AI prescription processing failed: %s", type(error).__name__)
        raise ApiError(502, FAILED) from None


def structure_intake(settings: dict, usage: _Usage, transcript: str,
                     patient: dict | None) -> tuple:
    if not settings["anthropicKey"]:
        raise ApiError(500, "AI prescription service is not configured")
    model = settings["anthropicModel"] or "claude-sonnet-4-5"
    tokens = max(1024, providers._leading_int(settings["maxTokens"] or "4096", 4096))
    from app.modules.ai_rag.service import ai_rag_context_service as rag_context

    rag_found = _rag_context(usage, transcript)
    rag = rag_context.prompt_section(rag_found)
    patient_text = format_patient(patient)
    debug = _debug(transcript, patient, None, rag_found)
    schema = json.dumps(_INTAKE_SCHEMA, indent=2)
    prompt = "\n".join([
        "Transform the doctor/nurse-patient intake transcript into structured pre-prescription"
        " intake JSON.",
        "No markdown, no explanations, no extra keys.",
        "Do not create prescription medication suggestions, diagnosis certainty, orders, or"
        " treatment plans.",
        "Only extract what was discussed for the doctor to review before prescribing.",
        "Use exactly this schema:", schema,
        "If a section is not discussed, return an empty array or null.", rag, patient_text,
        "Transcript:", transcript[:60000]])
    debug["prompts"].append({"provider": "claude", "model": model, "purpose": "intake",
                             "label": "structured_intake", "userPrompt": prompt})
    retry = "\n".join([
        "Return ONLY valid JSON. No markdown, no code fences, no commentary.",
        "Do not include prescription medication suggestions.", "Use exactly this schema:",
        schema, rag, patient_text, "Transcript:", transcript[:60000]])
    try:
        parsed = extract_json(_claude(settings, usage, model, tokens, prompt,
                                      "appointment_intake", 0))
        if parsed is None:
            logger.warning("Claude returned non-JSON intake content. Retrying.")
            second = _claude(settings, usage, model, tokens, retry, "appointment_intake", 1)
            debug["prompts"].append({"provider": "claude", "model": model, "purpose": "intake",
                                     "label": "strict_json_retry", "userPrompt": retry})
            parsed = extract_json(second)
        if parsed is None:
            lines = _lines(transcript)
            parsed = _stub(lines, "Structured intake unavailable. Transcript captured.",
                           {"prePrescriptionIntake": False},
                           {"prePrescriptionIntake": {
                               "chiefComplaint": None, "problemSummary": None, "symptoms": [],
                               "allergies": [], "currentMedications": [], "medicalHistory": [],
                               "redFlags": [], "notes": "\n".join(lines) or None}})
        return parsed, debug
    except (HttpFailure, OSError, ValueError) as error:
        logger.error("AI intake processing failed: %s", type(error).__name__)
        raise ApiError(502, FAILED) from None


def gemini_structured(engine, settings: dict, usage: _Usage, transcript: str, patient,
                      follow) -> tuple:
    """(result or None, prompts)."""
    if not settings["geminiKey"]:
        return None, []
    model = (_gemini_structured_model(engine) or settings["transcribeModel"]
             or "gemini-2.5-flash")
    version = settings["geminiVersion"] or "v1beta"
    today = datetime.now(UTC).date().isoformat()
    prompt = "\n".join([
        "You are a clinical extraction engine.",
        "Transform this consultation transcript into JSON only.",
        "No markdown, no explanations, no extra keys.", f"Current date (ISO): {today}.",
        _FOLLOW_DATE, _FOLLOW_TIME, "Use exactly this schema:", _schema(False),
        "reportPayload is mandatory and must not be an empty object.", _FILL, _TIMING, "",
        "reportPayload.consultationDraft is mandatory. Extract chief complaint, symptoms,"
        " allergies, clinical notes, diagnosis, lab orders, procedures, prescriptions, and"
        " follow-up from the transcript.",
        format_patient(patient), format_followup(follow), "Transcript:", transcript[:60000]])
    prompts = [{"provider": "gemini", "model": model, "purpose": "structured_fallback",
                "label": "structured_prescription_fallback", "userPrompt": prompt}]
    started = datetime.now(UTC)
    purpose = "structured_fallback"
    try:
        raw = providers.post(
            f"{GEMINI}/{version}/models/{model}:generateContent",
            {"x-goog-api-key": settings["geminiKey"]},
            {"contents": [{"role": "user", "parts": [{"text": prompt}]}],
             "generationConfig": {"temperature": 0, "responseMimeType": "application/json"}})
    except (HttpFailure, OSError) as error:
        status = error.status if isinstance(error, HttpFailure) else None
        if status is not None:
            usage.gemini(started, "failed", model, version, purpose, code=str(status),
                         category="provider_error")
        logger.warning("Gemini structured fallback failed")
        return None, prompts
    try:
        parsed = json.loads(raw)
        text = _text_of_gemini(parsed)
        metadata = parsed.get("usageMetadata")
        if not text:
            usage.gemini(started, "failed", model, version, purpose, metadata,
                         code="EMPTY_RESPONSE", category="empty_response")
            return None, prompts
        structured = extract_json(text)
        if not isinstance(structured, dict):
            usage.gemini(started, "failed", model, version, purpose, metadata,
                         code="INVALID_JSON", category="parse_error")
            return None, prompts
        usage.gemini(started, "success", model, version, purpose, metadata)
        return structured, prompts
    except ValueError:
        return None, prompts


# -- the entry point -----------------------------------------------------------------------

def _scope(engine, tenant: str, appointment_id: str) -> dict:
    with engine.connect() as conn:
        row = repo.appointment_scope(conn, tenant, appointment_id)
    if not row:
        raise not_found("Appointment not found")
    return row


def process(request: Request, user: User, appointment_id: str, kind: str, upload) -> dict:
    """processAppointmentAudio ('prescription') / processAppointmentIntakeAudio ('intake')
    from the appointment lookup on. `upload` is (content_type, filename, bytes)."""
    from app.modules.consultation_summary.service import consultation_summary_ai_service as ai

    engine = request.app.state.engine
    declared, filename, data = upload
    scope = _scope(engine, user.tenant_id, appointment_id)
    if len(data) > MAX_AUDIO_BYTES:
        raise ApiError(413, f"Audio file is too large. Maximum size is {MAX_AUDIO_MB} MB.")
    if not data:
        raise bad_request("Uploaded audio file is empty")
    mime = ai.audio_type(declared, filename, data)
    if not mime:
        raise bad_request("Unsupported audio format")
    mime = _normalize_mime(mime)
    recording = persist_recording(user.tenant_id, appointment_id, filename, mime, data)
    patient_id = str(scope["patientId"])
    usage = _Usage(engine, user, request, appointment_id, patient_id, mime, len(data))
    with engine.connect() as conn:
        settings = providers.config(conn)
    transcript = request_transcript(settings, usage, data, mime)
    patient = patient_context(engine, user.tenant_id, patient_id)
    if kind == "intake":
        result, debug = structure_intake(settings, usage, transcript, patient)
        state = normalize_intake(result, transcript)
    else:
        follow = followup_context(engine, user.tenant_id, scope)
        result, debug = structure_prescription(engine, settings, usage, transcript, patient,
                                               follow)
        state = normalize_state(apply_followup(result, follow), transcript)
    return {**state, "requestDebug": debug, "recording": recording}

"""The AI routes of an appointment: the AI Reporting switch, who may read what, the appointment,
the upload checks and the "nothing to summarise" answer, then the model call (summary_ai for the
summaries and dosing, audio for the scribe). With no provider key the answers are NestJS's own
"unavailable" errors.
"""

import json
import logging
from datetime import UTC, datetime

from fastapi import Request
from sqlalchemy.engine import Engine

from app.common.guards.auth import User
from app.core.dto import Field, string, string_list, uuid_value
from app.common.filters.errors import ApiError, bad_request, not_found
from app.common.guards.permissions import assert_permission
from app.common.interceptors.response import iso_utc
from app.modules.appointments.service import appointments_journey_service as journey
from app.modules.appointments.service import appointments_mapper_service as mapper
from app.modules.appointments.service import appointments_writes_service as writes
from app.modules.appointments.repository import appointments_repository as db
from app.modules.consultation_summary.repository import consultation_summary_repository as repo
from app.modules.consultation_summary.service import consultation_summary_audio_service as audio
from app.modules.consultation_summary.service import consultation_summary_summary_ai_service as summary_ai
from app.modules.ipd_ai.service import ipd_ai_providers_service as providers
from app.modules.patients.service.patients_intake_service import FEATURES, SCOPES

logger = logging.getLogger("klinivate")

SECTIONS = ("prescriptions", "doctors", "notes", "lab-orders", "procedures", "invoices")
SECTION_PERMISSIONS = {
    "prescriptions": ("tenant:opd.consultation:emr", "tenant:opd.consultation:view"),
    "doctors": ("tenant:opd.appointment:booking", "tenant:opd.consultation:emr",
                "tenant:opd.consultation:view"),
    "notes": ("tenant:opd.consultation:emr", "tenant:opd.consultation:view"),
    "lab-orders": ("tenant:diagnostics.laboratory:orders", "tenant:diagnostics.laboratory:results"),
    "procedures": ("tenant:procedure.workflow:read",),
    "invoices": ("tenant:finance.billing:invoice",),
}
EMPTY = {
    "prescriptions": "No prescriptions are on record for this patient yet, so there is nothing"
                     " to summarize.",
    "doctors": "No doctors are on record for this patient yet, so there is nothing to summarize.",
    "notes": "No consultation notes are on record for this patient yet, so there is nothing to"
             " summarize.",
    "lab-orders": "No lab reports are on record for this patient yet, so there is nothing to"
                  " summarize.",
    "procedures": "No procedures are on record for this patient yet, so there is nothing to"
                  " summarize.",
    "invoices": "No invoices are on record for this patient yet, so there is nothing to"
                " summarize.",
}
AUDIO_TYPES = {
    "audio/webm", "audio/wav", "audio/wave", "audio/x-wav", "audio/mpeg", "audio/x-mpeg",
    "audio/mpeg3", "audio/x-mpeg-3", "audio/mp3", "audio/x-mp3", "audio/mpga", "audio/mp4",
    "audio/m4a", "audio/x-m4a", "audio/aac", "audio/ogg", "audio/flac", "audio/x-flac",
    "video/webm"}
MPEG_TYPES = {"audio/mpeg", "audio/x-mpeg", "audio/mpeg3", "audio/x-mpeg-3", "audio/mp3",
              "audio/x-mp3", "audio/mpga"}
GENERIC_TYPES = {"", "application/octet-stream", "binary/octet-stream"}
MPEG_EXTENSIONS = {".mp3", ".mpeg", ".mpga"}
GATHER = {"page": 1, "limit": 50, "sortBy": None, "searchBy": None, "search": None,
          "filter": None, "path": ""}
SWITCHED_OFF = "is switched off for this clinic in Administration \u2192 AI Reporting."

DOSING = {
    "medicineId": Field(*uuid_value("medicineId"), optional=True),
    "medicine": Field(
        (lambda v: isinstance(v, str) and len(v) <= 200,
         "medicine must be shorter than or equal to 200 characters"),
        (lambda v: v is not None and v != "", "medicine should not be empty"),
        (lambda v: isinstance(v, str), "medicine must be a string")),
    "genericName": Field(*string("genericName", 200), optional=True),
    "strength": Field(*string("strength", 100), optional=True),
    "form": Field(*string("form", 100), optional=True),
    "diagnoses": Field(*string_list("diagnoses", 10, 200), optional=True),
}


def feature_enabled(engine: Engine, tenant: str, feature: str) -> bool:
    """AiReportingSettingsService.isFeatureEnabled: a failed lookup never switches AI off."""
    try:
        with engine.begin() as conn:
            row = repo.feature_toggles_row(conn, tenant)
            if not row:
                repo.insert_ai_settings(conn, tenant, json.dumps(dict.fromkeys(SCOPES, True)),
                                        json.dumps(dict.fromkeys(FEATURES, True)))
                return True
        return (row[0] or {}).get(feature) is not False
    except Exception:
        return True


def _age(born) -> int | None:
    if not born:
        return None
    try:
        born = born if hasattr(born, "year") else datetime.fromisoformat(str(born)[:10])
    except ValueError:
        return None
    now = datetime.now()
    age = now.year - born.year - ((now.month, now.day) < (born.month, born.day))
    return age if age >= 0 else None


def _profile(engine, tenant: str, appointment_id: str) -> dict | None:
    """resolvePatientProfile: who the summary is about."""
    with engine.connect() as conn:
        row = repo.patient_profile(conn, tenant, appointment_id)
    if not row or not row["id"]:
        return None
    return {"id": str(row["id"]), "age": _age(row["dateOfBirth"]), "gender": row["gender"],
            "notes": (row["notes"] or "").strip() or None}


def _meter(engine, user: User, request: Request, feature: str, purpose: str, appointment_id: str,
           patient_id) -> summary_ai.Meter:
    return summary_ai.Meter(engine, user, request.headers.get("x-request-id"), feature, purpose,
                            appointment_id, patient_id)


def _summarise(request: Request, user: User, appointment_id: str, patient_id, system: str,
               prompt: str) -> dict:
    engine = request.app.state.engine
    meter = _meter(engine, user, request, "ai_reporting", "clinical_summary", appointment_id,
                   patient_id)
    reply = summary_ai.summarise(engine, meter, system, prompt)
    if not reply:
        raise ApiError(502, "AI summary is currently unavailable. Please try again later.")
    return reply


def _holds(engine: Engine, user: User, key: str) -> bool:
    try:
        with engine.connect() as conn:
            assert_permission(conn, user.id, user.type, key, user.tenant_id)
        return True
    except ApiError:
        return False


def _now() -> str:
    return iso_utc(datetime.now(UTC).replace(tzinfo=None))


# -- dosing suggestion -------------------------------------------------------------------

def suggest_dosing(request: Request, user: User, appointment_id: str, dto: dict) -> dict:
    engine = request.app.state.engine
    if not feature_enabled(engine, user.tenant_id, "ai_prescription"):
        raise bad_request(f"AI prescription {SWITCHED_OFF}")
    with engine.connect() as conn:
        row = repo.appointment_exists(conn, user.tenant_id, appointment_id)
        stocked = None
        if dto.get("medicineId"):
            stocked = repo.stocked_medicine(conn, user.tenant_id, dto["medicineId"])
    if not row:
        raise not_found("Appointment not found")
    profile = _profile(engine, user.tenant_id, appointment_id) or {}
    form = summary_ai.pharmacy_form(dict(stocked)) if stocked else None
    system, prompt = summary_ai.dosing_prompt(
        dto["medicine"],
        ((stocked or {}).get("genericName") or "").strip() or dto.get("genericName"),
        ((stocked or {}).get("strength") or "").strip() or dto.get("strength"),
        form or dto.get("form"), bool(form), dto.get("diagnoses"), profile.get("age"),
        profile.get("gender"))
    meter = _meter(engine, user, request, "ai_prescription", "medicine_dosing", appointment_id,
                   profile.get("id"))
    suggestion = summary_ai.dosing(engine, meter, system, prompt)
    if not suggestion:
        raise ApiError(502, "AI dosing suggestion is currently unavailable.")
    return suggestion


# -- clinical summaries ------------------------------------------------------------------

def clinical_summary(request: Request, user: User, appointment_id: str) -> dict:
    engine = request.app.state.engine
    if not feature_enabled(engine, user.tenant_id, "clinical_summary"):
        raise bad_request(f"Consultation summary AI {SWITCHED_OFF}")
    prescriptions = any(_holds(engine, user, k) for k in SECTION_PERMISSIONS["prescriptions"])
    labs = _holds(engine, user, "tenant:diagnostics.laboratory:results")
    procedures = _holds(engine, user, "tenant:procedure.workflow:read")
    if not (prescriptions or labs or procedures):
        raise ApiError(403, "You do not have permission to view this clinical data.")
    with engine.connect() as conn:
        rx = journey.journey_prescriptions(conn, user, appointment_id, dict(GATHER), False)[0]
        orders = journey.journey_lab_orders(conn, user, appointment_id, dict(GATHER))[0]
        sittings = journey.journey_procedures(conn, user, appointment_id, dict(GATHER))[0]
        notes = journey.procedure_notes(
            conn, user, mapper.find(conn, user.tenant_id, appointment_id)["patientId"])
        visit = journey.journey_notes(conn, user, appointment_id, dict(GATHER), False)[0]
    found = [rx if prescriptions else [], visit if prescriptions else [],
             orders if labs else [], sittings if procedures else [], notes if procedures else []]
    generated = _now()
    if not any(found):
        return {"summary": "No prescriptions, lab reports, or procedures are on record for this"
                           " patient yet, so there is nothing to summarize.",
                "model": "none", "provider": "none", "generatedAt": _now()}
    profile = _profile(engine, user.tenant_id, appointment_id)
    system, prompt = summary_ai.clinical_summary_prompt(
        {"age": profile["age"], "gender": profile["gender"],
         "importantNotes": profile["notes"] if prescriptions else None} if profile else None,
        found[0], found[1], found[2], found[3], found[4])
    reply = _summarise(request, user, appointment_id, profile["id"] if profile else None,
                       system, prompt)
    return {**summary_ai.parse_summary(reply["summary"]), "model": reply["model"],
            "provider": reply["provider"], "generatedAt": generated}


def section_summary(request: Request, user: User, appointment_id: str, section: str) -> dict:
    engine = request.app.state.engine
    if not feature_enabled(engine, user.tenant_id, "clinical_summary"):
        raise bad_request(f"Consultation summary AI {SWITCHED_OFF}")
    if not any(_holds(engine, user, k) for k in SECTION_PERMISSIONS[section]):
        raise ApiError(403, "You do not have permission to view this clinical data.")
    query = dict(GATHER)
    lists = {
        "prescriptions": lambda c: journey.journey_prescriptions(c, user, appointment_id, query,
                                                                 False),
        "doctors": lambda c: journey.journey_doctors(c, user, appointment_id, query),
        "notes": lambda c: journey.journey_notes(c, user, appointment_id, query, False),
        "lab-orders": lambda c: journey.journey_lab_orders(c, user, appointment_id, query),
        "procedures": lambda c: journey.journey_procedures(c, user, appointment_id, query),
        "invoices": lambda c: journey.journey_invoices(c, user, appointment_id, query),
    }
    with engine.connect() as conn:
        items = lists[section](conn)[0]
    if not items:
        return {"summary": EMPTY[section], "model": "none", "provider": "none",
                "generatedAt": _now()}
    system, prompt = summary_ai.section_prompt(section, items)
    patient = _profile(engine, user.tenant_id, appointment_id)
    reply = _summarise(request, user, appointment_id, patient["id"] if patient else None,
                       system, prompt)
    titles = summary_ai.STRUCTURED.get(section)
    if titles:
        return {**summary_ai.parse_summary(reply["summary"], titles), "model": reply["model"],
                "provider": reply["provider"], "generatedAt": _now()}
    return {**reply, "generatedAt": _now()}


# -- consultation audio ------------------------------------------------------------------

def _mpeg_signature(data: bytes) -> bool:
    if len(data) < 3:
        return False
    return data[:3] == b"ID3" or (data[0] == 0xFF and (data[1] & 0xE0) == 0xE0)


def audio_type(declared: str | None, filename: str | None, data: bytes) -> str | None:
    kind = (declared or "").strip().lower()
    if kind in AUDIO_TYPES:
        if kind in MPEG_TYPES and not _mpeg_signature(data):
            return None
        return kind
    name = filename or ""
    extension = "." + name.rsplit(".", 1)[-1].strip().lower() if "." in name else ""
    if kind in GENERIC_TYPES and extension in MPEG_EXTENSIONS and _mpeg_signature(data):
        return "audio/mpeg"
    return None


def prepare_audio(request: Request, user: User, appointment_id: str) -> None:
    """What runs before the upload is read: the visit, the AI switch, the appointment."""
    engine = request.app.state.engine
    with engine.connect() as conn:
        appointment = mapper.find(conn, user.tenant_id, appointment_id)
    writes.assert_consultation_open(appointment)
    writes.take_over_online_booking(request, user, appointment["id"])
    if not feature_enabled(engine, user.tenant_id, "ai_prescription"):
        raise bad_request(f"AI prescription {SWITCHED_OFF}")


async def read_audio(request: Request) -> tuple[str | None, str | None, bytes]:
    """extractAudioFile: the first file part of a multipart request."""
    if not request.headers.get("content-type", "").startswith("multipart/"):
        raise bad_request("Request is not multipart")
    form = await request.form()
    for _, part in form.multi_items():
        if getattr(part, "filename", None):
            return part.content_type, part.filename, await part.read()
    raise bad_request("No audio file uploaded")


def process_audio(request: Request, user: User, appointment_id: str, kind: str, upload) -> dict:
    """processAiPrescriptionAudio / processAiIntakeAudio."""
    return audio.process(request, user, appointment_id, kind, upload)

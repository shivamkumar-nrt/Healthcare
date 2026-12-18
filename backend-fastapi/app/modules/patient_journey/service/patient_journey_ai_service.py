"""The AI history: prompt, provider calls, parsing and storage."""

import json
import logging
from datetime import UTC, datetime

from sqlalchemy.engine import Engine

from app.common.guards.auth import User
from app.common.filters.errors import ApiError, bad_request
from app.common.interceptors.response import iso_utc
from app.modules.patient_journey.repository import patient_journey_ai_repository as repo
from app.modules.patient_journey.entity.patient_journey_entity import (
    MAX_POINTS,
    PENDING_LABS,
    SOURCE_LIMIT,
    SOURCE_TYPES,
    SYSTEM_PROMPT,
)
from app.modules.patient_journey.service.patient_journey_common_service import local, patient_or_404
from app.modules.patient_journey.service.patient_journey_journey_service import assemble, can_view_billing
from app.modules.patients.service import patients_intake_service as intake

logger = logging.getLogger(__name__)


def user_prompt(records: list[dict]) -> str:
    lines = ["PATIENT RECORDS (oldest first):"]
    for record in sorted(records, key=lambda r: r["date"])[-SOURCE_LIMIT:]:
        marker = f" | marker: {record['statusMarker']}" if record["statusMarker"] else ""
        lines.append(f"- id={record['id']} | {record['date'][:10] or 'undated'} |"
                     f" {record['category']} | {record['title']}{marker}")
    return "\n".join(lines).strip()


def parse_points(raw: str, records: list[dict]) -> list[dict]:
    """Drops anything malformed; a point may only link to a record that was supplied."""
    start, end = raw.find("["), raw.rfind("]")
    if start == -1 or end <= start:
        return []
    try:
        parsed = json.loads(raw[start:end + 1])
    except ValueError:
        return []
    if not isinstance(parsed, list):
        return []
    known = {r["id"] for r in records}
    points: list[dict] = []
    for candidate in parsed:
        found = candidate if isinstance(candidate, dict) else {}
        words = found.get("text")
        words = words.strip() if isinstance(words, str) else ""
        if not words:
            continue
        tag, source, anchor = (found.get(k) for k in ("monthTag", "sourceType", "sourceRecordId"))
        points.append({
            "id": f"p{len(points) + 1}",
            "monthTag": tag.strip() if isinstance(tag, str) and tag.strip() else "Undated",
            "text": words,
            "sourceType": source if source in SOURCE_TYPES else "CONSULT",
            "sourceRecordId": anchor if isinstance(anchor, str) and anchor in known else None})
        # The last place is kept for the open-items point.
        if len(points) >= MAX_POINTS - 1:
            break
    return points


def open_items_text(engine: Engine, patient_id: str, tenant_id: str) -> str:
    """The closing point, built from live data so it cannot claim what is not so."""
    with engine.connect() as conn:
        params = {"patient": patient_id, "tenant": tenant_id}
        labs = repo.pending_lab_tests(conn, PENDING_LABS, **params)
        packages = repo.active_packages(conn, **params)
        patient = patient_or_404(conn, patient_id, tenant_id)
    parts = []
    names = list(dict.fromkeys(r["testName"] for r in labs if r["testName"]))
    if names:
        parts.append(f"Pending labs: {', '.join(names)}")
    owed = sum(max(0, p["sittingsPurchased"] - p["sittingsCompleted"]) for p in packages)
    if owed > 0:
        parts.append(f"{owed} package sitting(s) still due")
    consent = "Communication consent not captured"
    if patient["consentCapturedAt"]:
        consent = (f"Consent on record (WhatsApp {'yes' if patient['whatsappConsent'] else 'no'},"
                   f" promotional {'yes' if patient['promotionalConsent'] else 'no'})")
    parts.append(consent)
    return ". ".join(parts) + "."


def _enabled(engine: Engine, tenant_id: str) -> bool:
    """A settings lookup must never be the reason clinical AI stops working."""
    try:
        with engine.begin() as conn:
            row = repo.feature_toggles(conn, tenant_id)
            if not row:
                repo.insert_settings(conn, tenant_id,
                                     json.dumps(dict.fromkeys(intake.SCOPES, True)),
                                     json.dumps(dict.fromkeys(intake.FEATURES, True)))
                return True
        return (row[0] or {}).get("patient_journey") is not False
    except Exception:
        return True


def _gemini_model(engine: Engine) -> str:
    with engine.connect() as conn:
        stored = repo.gemini_report_model(conn)
    return (stored or "").strip() or intake.env("GEMINI_REPORT_MODEL") or "gemini-2.5-flash"


def _anthropic(config: dict, prompt: str) -> tuple:
    digits = config["tokens"] if config["tokens"].isdigit() else ""
    reply = intake.post(
        "https://api.anthropic.com/v1/messages",
        {"x-api-key": config["key"], "anthropic-version": "2023-06-01"},
        {"model": config["model"], "max_tokens": max(1024, int(digits or 0) or 4096),
         "system": SYSTEM_PROMPT,
         "messages": [{"role": "user", "content": [{"type": "text", "text": prompt}]}]},
        600)
    words = "\n".join(
        b.get("text", "") if b.get("type") == "text" else ""
        for b in reply.get("content") or []).strip()
    usage = reply.get("usage") or {}
    tokens = usage.get("input_tokens", 0), usage.get("output_tokens", 0)
    return words, *tokens, sum(tokens)


def _gemini(config: dict, prompt: str) -> tuple:
    reply = intake.post(
        f"https://generativelanguage.googleapis.com/{config['version']}/models/"
        f"{config['model']}:generateContent",
        {"x-goog-api-key": config["key"]},
        {"contents": [{"role": "user", "parts": [{"text": f"{SYSTEM_PROMPT}\n\n{prompt}"}]}],
         "generationConfig": {"temperature": 0.2, "responseMimeType": "application/json"}},
        300)
    words = "".join(
        part.get("text") or "" for candidate in reply.get("candidates") or []
        for part in (candidate.get("content") or {}).get("parts") or []).strip()
    usage = reply.get("usageMetadata") or {}
    return (words, usage.get("promptTokenCount", 0), usage.get("candidatesTokenCount", 0),
            usage.get("totalTokenCount", 0))


def _generate(engine: Engine, user: User, patient_id: str, request_id: str | None,
              prompt: str) -> tuple | None:
    """Anthropic first, then Gemini. Each attempt that is made is metered."""
    config = intake.config(engine)
    if config["gemini"]["key"]:
        config["gemini"]["model"] = _gemini_model(engine)
    for provider, call in (("anthropic", _anthropic), ("gemini", _gemini)):
        chosen = config[provider]
        if not chosen["key"]:
            continue
        started = datetime.now(UTC)
        facts = {
            "feature": "ai_reporting", "purpose": "patient_journey_history",
            "sourceEntityType": "patient", "sourceEntityId": patient_id,
            "patientId": patient_id, "requestId": request_id,
            "operation": "generateContent" if provider == "gemini" else "messages.create",
            "fileMimeType": None, "fileSizeBytes": None}

        def meter(status: str, inputs=0, outputs=0, total=0, error=None, *, _provider=provider,
                  _chosen=chosen, _started=started, _facts=facts):
            intake.record(
                engine, user, _provider, _chosen["model"], "", 0, _started, status=status,
                version=_chosen.get("version"), inputs=inputs, outputs=outputs,
                fields={**_facts, "totalTokens": total, "errorCategory": error})

        try:
            words, inputs, outputs, total = call(chosen, prompt)
        except Exception as error:
            # The class only: a provider's error text can quote the record it was sent.
            logger.warning("%s journey history failed: %s", provider, type(error).__name__)
            meter("failed", error="provider_error")
            continue
        meter("success" if words else "failed", inputs, outputs, total)
        if words:
            return words, chosen["model"], provider
    return None


def _store(engine: Engine, patient_id: str, tenant_id: str, values: dict) -> None:
    with engine.begin() as conn:
        updated = repo.update_summary(
            conn, {**values, "patient": patient_id, "tenant": tenant_id})
        if not updated:
            repo.insert_summary(conn, {**values, "patientId": patient_id, "tenantId": tenant_id})


def regenerate(engine: Engine, user: User, patient_id: str, request_id: str | None,
               source_appointment: str | None = None) -> dict:
    """A 502 keeps whatever was cached: an outage never drops a patient's history."""
    unavailable = ApiError(502, "AI history is currently unavailable. Please try again later.")
    with engine.connect() as conn:
        records = assemble(conn, patient_id, user.tenant_id, can_view_billing(conn, user))["records"]
    closing = open_items_text(engine, patient_id, user.tenant_id)
    if not records:
        raise unavailable
    if not _enabled(engine, user.tenant_id):
        raise bad_request("Patient journey AI is switched off for this clinic in Administration"
                          " → AI Reporting.")
    generated = _generate(engine, user, patient_id, request_id, user_prompt(records))
    if not generated:
        raise unavailable
    words, model, provider = generated
    points = parse_points(words, records)
    if not points:
        logger.warning("Journey history for patient %s produced no usable points", patient_id)
        raise unavailable
    points.append({"id": "open-items", "monthTag": "Open items", "text": closing,
                   "sourceType": "OPEN_ITEMS", "sourceRecordId": None})
    now = datetime.now(UTC)
    _store(engine, patient_id, user.tenant_id, {
        "points": json.dumps(points), "provider": provider, "model": model,
        "sourceAppointmentId": source_appointment, "sourceRecordCount": len(records),
        "generatedAt": local(now)})
    return {"points": points, "generatedAt": iso_utc(now), "stale": False, "provider": provider,
            "model": model}

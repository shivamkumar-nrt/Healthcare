"""The two provider calls behind the scribe: Gemini transcribes, Claude structures.

`post` is the only function here that leaves the machine.
"""

import base64
import json
import logging
import os
import re
import time
import urllib.error
import urllib.request
from datetime import UTC, datetime

from app.common.filters.errors import ApiError
from app.core.secret_crypto import decrypt_secret
from app.modules.ipd_ai.entity import ipd_ai_prompts_entity as prompts
from app.modules.ipd_ai.repository import ipd_ai_repository as repo

logger = logging.getLogger("klinivate")
FALLBACK_MODELS = ("gemini-2.5-flash", "gemini-2.0-flash")
TRANSIENT = {429, 500, 502, 503, 504}
NOT_HEARD = "Unable to transcribe the dictation. Try again."


class HttpFailure(Exception):
    def __init__(self, status: int, body: str):
        super().__init__(f"HTTP {status}")
        self.status, self.body = status, body


def post(url: str, headers: dict, body: dict) -> str:
    """The reply text. Raises HttpFailure for an error status, OSError for no answer."""
    request = urllib.request.Request(url, data=json.dumps(body).encode(),
                                     headers={"Content-Type": "application/json", **headers})
    try:
        with urllib.request.urlopen(request, timeout=300) as reply:
            return reply.read().decode()
    except urllib.error.HTTPError as error:
        raise HttpFailure(error.code, error.read().decode("utf-8", "replace")) from None


def _env(name: str) -> str:
    return os.environ.get(name, "").strip()


def config(conn) -> dict:
    """AiProviderConfigService: the platform row, with the environment behind each blank."""
    row = repo.find_provider_settings(conn)

    def pick(column: str, name: str) -> str:
        stored = row[column] if row else None
        return str(stored if stored is not None else "").strip() or _env(name)

    def secret(column: str, enabled: str, name: str) -> str:
        if row and not row[enabled]:
            return ""
        stored = ((row[column] if row else "") or "").strip()
        if stored:
            try:
                return decrypt_secret(stored).strip()
            except Exception:
                logger.error("Stored %s could not be decrypted; using the environment.", name)
        return _env(name)

    return {
        "geminiKey": secret("geminiApiKey", "geminiEnabled", "GEMINI_API_KEY"),
        "geminiVersion": pick("geminiApiVersion", "GEMINI_API_VERSION"),
        "transcribeModel": pick("geminiTranscribeModel", "GEMINI_TRANSCRIBE_MODEL"),
        "attempts": pick("geminiTranscribeMaxAttempts", "GEMINI_TRANSCRIBE_MAX_ATTEMPTS"),
        "fallbacks": pick("geminiTranscribeFallbackModels", "GEMINI_TRANSCRIBE_FALLBACK_MODELS"),
        "anthropicKey": secret("anthropicApiKey", "anthropicEnabled", "ANTHROPIC_API_KEY"),
        "anthropicModel": pick("anthropicModel", "ANTHROPIC_MODEL"),
        "maxTokens": pick("anthropicMaxOutputTokens", "ANTHROPIC_MAX_OUTPUT_TOKENS"),
    }


def _leading_int(value: str, fallback: int) -> int:
    """Number.parseInt(value, 10) || fallback."""
    found = re.match(r"\s*[+-]?\d+", value or "")
    return (int(found[0]) if found else 0) or fallback


def _meter(engine, user, usage: dict, provider: str, model: str, started: datetime,
           status: str, **fields) -> None:
    # Imported here so this module loads without the patients one.
    from app.modules.patients.service import patients_intake_service as intake

    inputs, outputs = fields.pop("inputs", 0), fields.pop("outputs", 0)
    intake.record(
        engine, user, provider, model, usage["fileMimeType"], usage["fileSizeBytes"], started,
        status=status, inputs=inputs, outputs=outputs,
        fields={"requestId": usage["requestId"], "feature": "ipd_scribe", "sourceModule": "ipd",
                "sourceEntityType": "ipd_admission", "sourceEntityId": usage["admissionId"],
                "patientId": usage["patientId"], **fields})


def transcribe(engine, user, settings: dict, audio: bytes, use_case: str, usage: dict) -> tuple:
    """(transcript, model)."""
    if not settings["geminiKey"]:
        raise ApiError(500, "The transcription service is not configured")
    base = (_env("GEMINI_BASE_URL") or "https://generativelanguage.googleapis.com").rstrip("/")
    fallbacks = [m.strip() for m in settings["fallbacks"].split(",") if m.strip()]
    models = list(dict.fromkeys([settings["transcribeModel"] or "gemini-2.5-flash",
                                 *(fallbacks or FALLBACK_MODELS)]))
    version = settings["geminiVersion"] or "v1beta"
    attempts = max(1, _leading_int(settings["attempts"] or "2", 2))
    body = {"contents": [{"role": "user", "parts": [
        {"text": prompts.TRANSCRIPTION[use_case]},
        {"inlineData": {"mimeType": usage["fileMimeType"],
                        "data": base64.b64encode(audio).decode()}}]}],
        "generationConfig": {"temperature": 0, "responseMimeType": "text/plain"}}
    last = 0
    for index, model in enumerate(models):
        for attempt in range(1, attempts + 1):
            started = datetime.now(UTC)

            def meter(status, metadata=None, code=None, category=None, *, _model=model,
                      _started=started, _retry=index * attempts + attempt - 1):
                metadata = metadata or {}
                _meter(engine, user, usage, "gemini", _model, _started, status,
                       apiVersion=version, operation="generateContent",
                       purpose="transcription", inputs=metadata.get("promptTokenCount", 0),
                       outputs=metadata.get("candidatesTokenCount", 0),
                       totalTokens=metadata.get("totalTokenCount", 0),
                       cachedInputTokens=metadata.get("cachedContentTokenCount", 0),
                       retryAttempt=_retry, errorCode=code, errorCategory=category)

            try:
                raw = post(f"{base}/{version}/models/{model}:generateContent",
                           {"x-goog-api-key": settings["geminiKey"]}, body)
            except HttpFailure as failure:
                last = failure.status
                transient = last in TRANSIENT
                missing = last == 404 and "not found" in failure.body.lower()
                meter("failed", None, str(last), "model_unavailable" if missing
                      else "transient_provider_error" if transient else "provider_error")
                if transient and attempt < attempts:
                    time.sleep(0.25 * attempt)
                    continue
                if transient or missing:
                    break
                logger.error("Transcription failed: %s", last)
                raise ApiError(502, NOT_HEARD) from None
            except OSError:
                last = 0
                meter("failed", None, "NETWORK", "transient_provider_error")
                if attempt < attempts:
                    time.sleep(0.25 * attempt)
                    continue
                break
            parsed = json.loads(raw)
            text = "\n".join(
                part["text"] if isinstance(part.get("text"), str) else ""
                for candidate in parsed.get("candidates") or []
                for part in (candidate.get("content") or {}).get("parts") or []).strip()
            if not text:
                meter("failed", parsed.get("usageMetadata"), "EMPTY_TRANSCRIPT",
                      "empty_response")
                if attempt < attempts:
                    time.sleep(0.25 * attempt)
                    continue
                break
            meter("success", parsed.get("usageMetadata"))
            return text, model
    logger.error("Transcription failed on every model (last status %s)", last)
    raise ApiError(502, NOT_HEARD)


def structure(engine, user, settings: dict, prompt: str, use_case: str, usage: dict) -> tuple:
    """(reply, model)."""
    if not settings["anthropicKey"]:
        raise ApiError(500, "The AI scribe is not configured")
    model = settings["anthropicModel"] or "claude-sonnet-4-5"
    tokens = max(1024, _leading_int(settings["maxTokens"] or "4096", 4096))
    started = datetime.now(UTC)
    facts = {"operation": "messages.create", "purpose": use_case}
    try:
        reply = json.loads(post(
            "https://api.anthropic.com/v1/messages",
            {"x-api-key": settings["anthropicKey"], "anthropic-version": "2023-06-01"},
            {"model": model, "max_tokens": tokens, "temperature": 0,
             "messages": [{"role": "user", "content": [{"type": "text", "text": prompt}]}]}))
    except (HttpFailure, OSError, ValueError) as error:
        _meter(engine, user, usage, "anthropic", model, started, "failed", **facts,
               errorCode=type(error).__name__, errorCategory="provider_error")
        logger.error("Structuring failed: %s", type(error).__name__)
        raise ApiError(502, "Unable to read the dictation. Try again.") from None
    used = reply.get("usage") or {}
    inputs, outputs = used.get("input_tokens") or 0, used.get("output_tokens") or 0
    _meter(engine, user, usage, "anthropic", model, started, "success", **facts, inputs=inputs,
           outputs=outputs, totalTokens=inputs + outputs,
           cachedInputTokens=used.get("cache_read_input_tokens") or 0)
    words = "\n".join(
        block["text"] if isinstance(block, dict) and block.get("type") == "text"
        and isinstance(block.get("text"), str) else ""
        for block in reply.get("content") or []).strip()
    return words, model

"""Reads a filled paper intake form with Gemini, then Claude. Nothing is saved.

Keys come from the admin's AI settings, then the environment. A key stored
encrypted can only be read when the `cryptography` package is installed.
"""

import base64
import hashlib
import json
import logging
import os
import urllib.error
import urllib.request
from datetime import UTC, datetime

from sqlalchemy.engine import Engine

from app.common.guards.auth import User
from app.common.filters.errors import ApiError, bad_request
from app.modules.patients.repository import patients_intake_repository as repo
from app.modules.patients.service import patients_intake_normalize_service as intake_normalize

logger = logging.getLogger("klinivate")

ALLOWED_TYPES = ("application/pdf", "image/png", "image/jpeg", "image/webp")
FAILED = "Could not read the intake form automatically. Please add the patient manually."
FEATURES = ("ai_prescription", "lab_extraction", "report_chat", "clinical_summary",
            "patient_journey", "patient_intake", "rx_quantity", "ipd_scribe")
SCOPES = ("overview", "revenue", "patients", "appointments", "lab", "pharmacy", "procedures",
          "communications", "audit")


class NotConfigured(Exception):
    pass


def _enabled(engine: Engine, tenant_id: str) -> bool:
    """A settings lookup must never be the reason AI stops working."""
    try:
        with engine.begin() as conn:
            row = repo.reporting_toggles(conn, tenant_id)
            if not row:
                repo.insert_reporting_settings(
                    conn, {"t": tenant_id, "s": json.dumps(dict.fromkeys(SCOPES, True)),
                           "f": json.dumps(dict.fromkeys(FEATURES, True))})
                return True
        return (row[0] or {}).get("patient_intake") is not False
    except Exception:
        return True


def _decrypt(payload: str) -> str:
    from cryptography.hazmat.primitives.ciphers.aead import AESGCM

    if os.environ.get("NODE_ENV", "").lower() == "production":
        from app.core.secret_crypto import _key  # no JWT_SECRET fallback in production
        key = _key()
    else:
        source = (os.environ.get("TOTP_ENCRYPTION_KEY") or os.environ.get("JWT_SECRET")
                  or "klinivate-fallback-secret")
        key = hashlib.sha256(source.encode()).digest()
    iv, tag, data = (base64.b64decode(part) for part in payload.split("."))
    return AESGCM(key).decrypt(iv, data + tag, None).decode()


def env(name: str) -> str:
    return os.environ.get(name, "").strip()


def config(engine: Engine) -> dict:
    with engine.connect() as conn:
        row = repo.provider_settings(conn)

    def pick(column: str, name: str) -> str:
        return str((row and row[column]) or "").strip() or env(name)

    def secret(column: str, enabled: str, name: str) -> str:
        if row and not row[enabled]:
            return ""
        stored = ((row and row[column]) or "").strip()
        if not stored:
            return env(name)
        try:
            return _decrypt(stored).strip()
        except Exception:
            logger.error("Stored %s could not be decrypted; using the environment value.", name)
            return env(name)

    return {
        "gemini": {
            "key": secret("geminiApiKey", "geminiEnabled", "GEMINI_API_KEY"),
            "model": pick("geminiLabModel", "GEMINI_LAB_MODEL") or "gemini-2.5-flash",
            "version": pick("geminiApiVersion", "GEMINI_API_VERSION") or "v1beta",
        },
        "anthropic": {
            "key": secret("anthropicApiKey", "anthropicEnabled", "ANTHROPIC_API_KEY"),
            "model": pick("anthropicModel", "ANTHROPIC_MODEL") or "claude-sonnet-4-5",
            "tokens": pick("anthropicMaxOutputTokens", "ANTHROPIC_MAX_OUTPUT_TOKENS"),
        },
    }


def post(url: str, headers: dict, body: dict, timeout: int) -> dict:
    request = urllib.request.Request(
        url, data=json.dumps(body).encode(),
        headers={"Content-Type": "application/json", **headers})
    try:
        with urllib.request.urlopen(request, timeout=timeout) as reply:
            return json.load(reply)
    except urllib.error.HTTPError as error:
        # The status only: a provider's error text can quote the form it was sent.
        raise RuntimeError(f"HTTP {error.code}") from None


def _gemini(config: dict, mimetype: str, data: str, prompt: str) -> tuple:
    if not config["key"]:
        raise NotConfigured
    reply = post(
        f"https://generativelanguage.googleapis.com/{config['version']}/models/"
        f"{config['model']}:generateContent",
        {"x-goog-api-key": config["key"]},
        {"contents": [{"role": "user", "parts": [
            {"text": prompt}, {"inlineData": {"mimeType": mimetype, "data": data}}]}],
         "generationConfig": {"temperature": 0, "responseMimeType": "application/json"}},
        60)
    words = "\n".join(
        part.get("text") or "" for candidate in reply.get("candidates") or []
        for part in (candidate.get("content") or {}).get("parts") or []).strip()
    usage = reply.get("usageMetadata") or {}
    return (words, config["version"], usage.get("promptTokenCount", 0),
            usage.get("candidatesTokenCount", 0))


def _anthropic(config: dict, mimetype: str, data: str, prompt: str) -> tuple:
    if not config["key"]:
        raise NotConfigured
    digits = config["tokens"] if config["tokens"].isdigit() else ""
    block = {"type": "document" if mimetype == "application/pdf" else "image",
             "source": {"type": "base64", "media_type": mimetype, "data": data}}
    reply = post(
        "https://api.anthropic.com/v1/messages",
        {"x-api-key": config["key"], "anthropic-version": "2023-06-01"},
        {"model": config["model"], "max_tokens": max(2048, int(digits or 0) or 4096),
         "messages": [{"role": "user", "content": [block, {"type": "text", "text": prompt}]}]},
        600)
    words = "\n".join(
        b.get("text", "") if b.get("type") == "text" else ""
        for b in reply.get("content") or []).strip()
    usage = reply.get("usage") or {}
    return words, None, usage.get("input_tokens", 0), usage.get("output_tokens", 0)


def record(engine: Engine, user: User, provider: str, model: str, mimetype: str, size: int,
            started: datetime, *, status: str, version=None, inputs=0, outputs=0,
            error_code=None, fields: dict | None = None) -> None:
    """AiUsageService.recordUsage: metering never breaks the request."""
    try:
        completed = datetime.now(UTC)
        with engine.begin() as conn:
            price = None
            for extra, purpose in ((" AND purpose = :purpose", (fields or {}).get("purpose", "intake_form_extraction")),
                                   (" AND purpose = :purpose", "default"), ("", None)):
                price = repo.model_price(
                    conn, {"provider": provider, "model": model, "purpose": purpose}, extra)
                if price:
                    break

            def rate(column: str) -> float:
                return float(price[column] or 0) if price else 0.0

            in_rate, out_rate = rate("inputTokenRatePerMillion"), rate("outputTokenRatePerMillion")
            fixed = rate("fixedRequestCharge")
            in_charge, out_charge = inputs / 1e6 * in_rate, outputs / 1e6 * out_rate
            total = in_charge + out_charge + fixed
            values = {
                "tenantId": user.tenant_id, "userId": user.id, "userType": user.type,
                "feature": "patient_intake", "purpose": "intake_form_extraction",
                "sourceModule": "patients", "sourceEntityType": "patient_intake_form",
                "provider": provider, "model": model, "apiVersion": version,
                "operation": "generateContent" if provider == "gemini" else "messages.create",
                "inputTokens": inputs, "outputTokens": outputs, "totalTokens": inputs + outputs,
                "currency": price["currency"] if price else "USD",
                "inputTokenRatePerMillion": f"{in_rate:.6f}",
                "outputTokenRatePerMillion": f"{out_rate:.6f}",
                "fixedRequestCharge": f"{fixed:.6f}", "inputCharge": f"{in_charge:.8f}",
                "outputCharge": f"{out_charge:.8f}", "totalCharge": f"{total:.8f}",
                "creditUnits": f"{total:.8f}",
                "startedAt": started.astimezone().replace(tzinfo=None),
                "completedAt": completed.astimezone().replace(tzinfo=None),
                "durationMs": max(int((completed - started).total_seconds() * 1000), 0),
                "status": status, "errorCode": error_code, "fileMimeType": mimetype[:120],
                "fileSizeBytes": size, **(fields or {}),
            }
            repo.insert_usage_event(conn, values)
    except Exception:
        logger.warning("AI usage event skipped")


def extract(engine: Engine, user: User, mimetype: str, content: bytes) -> dict:
    if mimetype not in ALLOWED_TYPES:
        raise bad_request("Upload the intake form as a PDF, JPG, PNG or WebP file.")
    if len(content) > 10 * 1024 * 1024:
        raise bad_request("The intake form file must be 10 MB or smaller.")
    # Asked before the form is sent anywhere.
    if not _enabled(engine, user.tenant_id):
        raise bad_request(
            "Reading intake forms with AI is switched off for this clinic in Administration"
            " → AI Reporting. Add the patient manually instead.")
    prompt = intake_normalize.build_prompt()
    data = base64.b64encode(content).decode()
    for provider, call in (("gemini", _gemini), ("anthropic", _anthropic)):
        started = datetime.now(UTC)
        settings = config(engine)[provider]
        common = (engine, user, provider, settings["model"], mimetype, len(content), started)
        try:
            words, version, inputs, outputs = call(settings, mimetype, data, prompt)
        except Exception as error:
            # The names NestJS records as the usage event's error code.
            code = ("InternalServerErrorException" if isinstance(error, NotConfigured)
                    else "Error")
            record(*common, status="failed", error_code=code)
            logger.warning("%s intake extraction failed (%s)", provider, type(error).__name__)
            continue
        record(*common, status="success", version=version, inputs=inputs, outputs=outputs)
        parsed = intake_normalize.parse_reply(words)
        if not parsed and not isinstance(parsed, (dict, list)):
            break
        return {"values": intake_normalize.normalize(parsed), "source": provider}
    raise ApiError(500, FAILED)

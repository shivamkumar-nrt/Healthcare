"""Reading a report with AI (LabAiExtractionService): Gemini first, Claude as fallback, each
call metered. With no provider key every attempt ends as in NestJS and is metered as failed."""

import base64
import json
import logging
import os
import re
from datetime import UTC, datetime

from sqlalchemy.engine import Engine

from app.common.guards.auth import User
from app.common.filters.errors import ApiError, bad_request
from app.modules.ai_usage.service.ai_usage_record_service import record_usage
from app.modules.ipd_ai.service import ipd_ai_providers_service as providers
from app.modules.lab.repository import lab_repository as repo
from app.modules.lab.entity.lab_entity import AI_FEATURES, AI_SCOPES

logger = logging.getLogger("klinivate")
NOT_READ = "Could not read the report automatically. Please enter the values manually."

SWITCHED_OFF = ("Lab report extraction is switched off for this clinic in Administration →"
                " AI Reporting.")
_SCOPES = AI_SCOPES
_FEATURES = AI_FEATURES


def assert_enabled(engine: Engine, tenant: str) -> None:
    """A settings lookup that fails does not switch the feature off."""
    try:
        with engine.begin() as conn:
            row = repo.ai_feature_toggles(conn, tenant)
            if not row:
                repo.insert(conn, "ai_reporting_settings", {
                    "tenantId": tenant, "enabled": True,
                    "dataScopes": dict.fromkeys(_SCOPES, True),
                    "featureToggles": dict.fromkeys(_FEATURES, True)})
    except Exception:
        return
    if row and (row["featureToggles"] or {}).get("lab_extraction") is False:
        raise bad_request(SWITCHED_OFF)


def _models(engine: Engine) -> dict:
    try:
        with engine.connect() as conn:
            row = repo.ai_provider_settings(conn) or {}
    except Exception:
        row = {}
    return {
        "gemini": row.get("geminiLabModel") or os.environ.get("GEMINI_LAB_MODEL")
        or "gemini-2.5-flash",
        "anthropic": row.get("anthropicModel") or os.environ.get("ANTHROPIC_MODEL")
        or "claude-sonnet-4-5",
    }


def fail(engine: Engine, user: User, source_id: str, mimetype: str, size: int,
         message: str) -> None:
    """Records one failed call per provider, then raises."""
    models = _models(engine)
    for provider, operation in (("gemini", "generateContent"), ("anthropic", "messages.create")):
        now = datetime.now(UTC)
        record_usage(engine, {
            "tenantId": user.tenant_id, "userId": user.id, "userType": user.type,
            "feature": "lab_extraction", "purpose": "lab_report_extraction",
            "sourceModule": "lab", "sourceEntityType": "lab_order", "sourceEntityId": source_id,
            "provider": provider, "model": models[provider], "operation": operation,
            "fileMimeType": mimetype, "fileSizeBytes": size, "startedAt": now,
            "completedAt": now, "status": "failed", "errorCode": "InternalServerErrorException"})
    raise ApiError(500, message)


# -- the provider calls --

def _error_name(error: Exception) -> str:
    return "InternalServerErrorException" if isinstance(error, ApiError) else "Error"


def _int(value, fallback: int) -> int:
    return providers._leading_int(str(value or ""), fallback)


def _gemini(config: dict, models: dict, mimetype: str, data: str, prompt: str, limit: dict):
    if not config["geminiKey"]:
        raise ApiError(500, "Gemini is not configured")
    version = config["geminiVersion"] or "v1beta"
    base = (os.environ.get("GEMINI_BASE_URL") or "https://generativelanguage.googleapis.com"
            ).rstrip("/")
    model = models["gemini"]
    raw = providers.post(
        f"{base}/{version}/models/{model}:generateContent", {"x-goog-api-key": config["geminiKey"]},
        {"contents": [{"role": "user", "parts": [
            {"text": prompt}, {"inlineData": {"mimeType": mimetype, "data": data}}]}],
         "generationConfig": {"temperature": 0, "responseMimeType": "application/json"}})
    parsed = json.loads(raw)
    text = "\n".join(part["text"] if isinstance(part.get("text"), str) else ""
                     for candidate in parsed.get("candidates") or []
                     for part in (candidate.get("content") or {}).get("parts") or []).strip()
    used = parsed.get("usageMetadata") or {}
    return (text, model, version, used.get("promptTokenCount") or 0,
            used.get("candidatesTokenCount") or 0)


def _claude(config: dict, models: dict, mimetype: str, data: str, prompt: str, limit: dict):
    if not config["anthropicKey"]:
        raise ApiError(500, "Anthropic is not configured")
    model = models["anthropic"]
    tokens = max(1024, _int(config["maxTokens"] or "4096", 4096), limit.get("tokens", 0))
    kind = "document" if mimetype == "application/pdf" else "image"
    block = {"type": kind, "source": {"type": "base64", "media_type": mimetype, "data": data}}
    reply = json.loads(providers.post(
        "https://api.anthropic.com/v1/messages",
        {"x-api-key": config["anthropicKey"], "anthropic-version": "2023-06-01"},
        {"model": model, "max_tokens": tokens,
         "messages": [{"role": "user", "content": [block, {"type": "text", "text": prompt}]}]}))
    text = "\n".join(b["text"] if isinstance(b, dict) and b.get("type") == "text"
                     and isinstance(b.get("text"), str) else ""
                     for b in reply.get("content") or []).strip()
    used = reply.get("usage") or {}
    return text, model, None, used.get("input_tokens") or 0, used.get("output_tokens") or 0


def _run(engine, user, provider: str, source_id: str, mimetype: str, size: int, data: str,
         prompt: str, limit: dict) -> str:
    with engine.connect() as conn:
        config = providers.config(conn)
    models = _models(engine)
    call = _gemini if provider == "gemini" else _claude
    operation = "generateContent" if provider == "gemini" else "messages.create"
    started = datetime.now(UTC)
    base = {"tenantId": user.tenant_id, "userId": user.id, "userType": user.type,
            "feature": "lab_extraction", "purpose": "lab_report_extraction",
            "sourceModule": "lab", "sourceEntityType": "lab_order", "sourceEntityId": source_id,
            "provider": provider, "operation": operation, "fileMimeType": mimetype,
            "fileSizeBytes": size, "startedAt": started}
    try:
        text, model, version, inputs, outputs = call(config, models, mimetype, data, prompt, limit)
    except (ApiError, providers.HttpFailure, OSError, ValueError) as error:
        record_usage(engine, {**base, "model": models[provider], "completedAt": datetime.now(UTC),
                              "status": "failed", "errorCode": _error_name(error)})
        raise
    record_usage(engine, {**base, "model": model, "apiVersion": version, "inputTokens": inputs,
                          "outputTokens": outputs, "totalTokens": inputs + outputs,
                          "completedAt": datetime.now(UTC), "status": "success"})
    return text


def parse_json(text: str):
    trimmed = (text or "").strip()
    if not trimmed:
        return None
    fenced = re.search(r"```(?:json)?\s*([\s\S]*?)```", trimmed, re.I)
    candidate = (fenced[1].strip() if fenced else "") or trimmed
    first, last = candidate.find("{"), candidate.rfind("}")
    payload = candidate[first:last + 1] if first != -1 and last >= first else candidate
    try:
        return json.loads(payload)
    except ValueError:
        return None


def prompt_for(targets: list[dict]) -> str:
    lines = "\n".join(
        f"- testId: {t['testId']} ({t['testName']})\n  parameters:"
        f" {', '.join(t['parameters']) or '(none listed)'}" for t in targets)
    return "\n".join([
        "You are a medical laboratory data-extraction assistant. Read the attached lab report"
        " (PDF or image) and extract the measured result values.",
        "Map every value to one of the tests and parameter names listed below. Use ONLY the exact"
        " testId and parameter names provided \u2014 do not invent tests or parameters.",
        "If a parameter is not present on the report, omit it. Provide each value exactly as"
        " printed (number or short text), without units.",
        "",
        "Return ONLY JSON in exactly this shape (no prose, no markdown):",
        '{"tests":[{"testId":"<one of the listed testIds>","results":[{"paramName":"<one of the'
        ' listed parameters>","value":"<value as printed>"}]}]}',
        "",
        "Tests and parameters:",
        lines])


def normalize(parsed, targets: list[dict]) -> list[dict]:
    raw = parsed.get("tests") if isinstance(parsed, dict) else None
    if not isinstance(raw, list):
        return []
    allowed = {t["testId"]: t["parameters"] for t in targets}
    tests = []
    for item in raw:
        if not isinstance(item, dict) or not isinstance(item.get("testId"), str):
            continue
        params, lines = allowed.get(item["testId"]), item.get("results")
        if params is None or not isinstance(lines, list):
            continue
        seen, results = set(), []
        for line in lines:
            if not isinstance(line, dict):
                continue
            name, value = line.get("paramName"), line.get("value")
            if not isinstance(name, str) or value is None:
                continue
            canonical = next((p for p in params if p.lower() == name.strip().lower()), None)
            if not canonical or canonical in seen:
                continue
            seen.add(canonical)
            results.append({"paramName": canonical, "value": _js_string(value).strip()})
        if results:
            tests.append({"testId": item["testId"], "results": results})
    return tests


def _js_string(value) -> str:
    if isinstance(value, bool):
        return "true" if value else "false"
    if isinstance(value, float) and value.is_integer():
        return str(int(value))
    return str(value)


def extract(engine: Engine, user: User, order_id: str, targets: list[dict], mimetype: str,
            content: bytes) -> dict:
    """Gemini, then Claude; the technician reviews the values, nothing is saved but the timeline."""
    assert_enabled(engine, user.tenant_id)
    data, prompt = base64.b64encode(content).decode(), prompt_for(targets)
    answer, source = None, None
    for provider in ("gemini", "anthropic"):
        try:
            answer = _run(engine, user, provider, order_id, mimetype, len(content), data, prompt, {})
            source = provider
            break
        except (ApiError, providers.HttpFailure, OSError, ValueError) as error:
            logger.warning("%s lab extraction failed for %s: %s", provider, order_id,
                           type(error).__name__)
    if source is None:
        raise ApiError(500, NOT_READ)
    return {"tests": normalize(parse_json(answer), targets), "source": source}


# -- a whole outside report (extractFullReport) --

FULL_LIMIT = {"tokens": 16000}
FULL_UNREAD = "Could not read the report automatically. Please try again or read it by hand."


def full_prompt() -> str:
    return "\n".join([
        "You are a medical laboratory data-extraction assistant. Read the attached lab report"
        " (PDF or image) from an outside laboratory.",
        "List EVERY test on it, and under each test every measured parameter, exactly as printed:"
        " the value, its unit, the reference range and the flag (Normal, High, Low or Critical,"
        ' as the report marks it; "" if it does not).',
        "Do not invent anything. Skip headers, patient details, signatures and notes. A"
        " single-value test is one parameter named like the test.",
        "",
        "Return ONLY JSON in exactly this shape (no prose, no markdown):",
        '{"tests":[{"testName":"","results":[{"paramName":"","value":"","unit":"","refRange":"",'
        '"flag":""}]}]}'])


def _text(value, limit: int) -> str:
    if isinstance(value, bool) or not isinstance(value, (str, int, float)):
        return ""
    return _js_string(value).strip()[:limit]


def normalize_full_report(parsed) -> list[dict]:
    raw = parsed.get("tests") if isinstance(parsed, dict) else None
    if not isinstance(raw, list):
        return []
    tests = []
    for item in raw[:60]:
        if not isinstance(item, dict):
            continue
        name, lines = _text(item.get("testName"), 255), item.get("results")
        if not name or not isinstance(lines, list):
            continue
        results = []
        for line in lines[:80]:
            if not isinstance(line, dict):
                continue
            param, value = _text(line.get("paramName"), 255), _text(line.get("value"), 120)
            if not param or not value:
                continue
            results.append({"paramName": param, "value": value,
                            "unit": _text(line.get("unit"), 80),
                            "refRange": _text(line.get("refRange"), 120),
                            "flag": _text(line.get("flag"), 20)})
        if results:
            tests.append({"testName": name, "results": results})
    return tests


def extract_full_report(engine: Engine, user: User, reference_id: str, mimetype: str,
                        content: bytes) -> dict:
    """Gemini then Claude; an answer with no test counts as not read by that provider."""
    assert_enabled(engine, user.tenant_id)
    data, prompt = base64.b64encode(content).decode(), full_prompt()
    answered = None
    for provider in ("gemini", "anthropic"):
        try:
            answer = _run(engine, user, provider, reference_id, mimetype, len(content), data,
                          prompt, FULL_LIMIT)
            answered = provider
            tests = normalize_full_report(parse_json(answer))
            if tests:
                return {"tests": tests, "source": provider}
            logger.warning("%s read no test from report %s", provider, reference_id)
        except (ApiError, providers.HttpFailure, OSError, ValueError) as error:
            logger.warning("%s full-report extraction failed for %s: %s", provider,
                           reference_id, type(error).__name__)
    if not answered:
        raise ApiError(500, FULL_UNREAD)
    return {"tests": [], "source": answered}

"""settings/ai-providers (platform admins) and settings/ai-reporting (each clinic)."""

import os
import re

from app.common.guards.auth import User
from app.common.filters.errors import bad_request, forbidden
from app.common.interceptors.response import iso_utc
from app.core.secret_crypto import decrypt_secret, encrypt_secret
from app.modules.settings.entity.ai import (FEATURES, PROVIDERS, REPORTING, SCOPES, SECRETS,
                                              TEXTS)
from app.modules.settings.repository import ai as repo
from app.modules.settings.repository import base as store


def _env(key: str) -> str:
    return os.environ.get(key, "").strip()


def _environment_seed() -> dict:
    """The first read of the platform row copies whatever the environment configures."""
    def secret(key):
        return encrypt_secret(_env(key)) if _env(key) else ""

    def number(key):
        match = re.match(r"\s*[+-]?\d+", _env(key))
        return int(match[0]) if match else None

    return {
        "anthropicApiKey": secret("ANTHROPIC_API_KEY"),
        "anthropicModel": _env("ANTHROPIC_MODEL"),
        "anthropicMaxOutputTokens": number("ANTHROPIC_MAX_OUTPUT_TOKENS"),
        "geminiApiKey": secret("GEMINI_API_KEY"),
        "geminiApiVersion": _env("GEMINI_API_VERSION"),
        "geminiTranscribeModel": _env("GEMINI_TRANSCRIBE_MODEL"),
        "geminiReportModel": _env("GEMINI_REPORT_MODEL"),
        "geminiStructuredModel": _env("GEMINI_STRUCTURED_MODEL"),
        "geminiLabModel": _env("GEMINI_LAB_MODEL"),
        "geminiTranscribeMaxAttempts": number("GEMINI_TRANSCRIBE_MAX_ATTEMPTS"),
        "geminiTranscribeFallbackModels": _env("GEMINI_TRANSCRIBE_FALLBACK_MODELS"),
    }


def global_row(conn):
    """The single platform-wide ai_provider_settings row."""
    row = repo.find_global(conn)
    return row or store.insert_row(conn, PROVIDERS, {"tenantId": None, **_environment_seed()})


def _hint(stored: str) -> str | None:
    if not stored:
        return None
    try:
        plain = decrypt_secret(stored)
    except ValueError:
        return None
    return "\u2022" * 4 if len(plain) <= 4 else "\u2022" * 8 + plain[-4:]


def provider_response(row) -> dict:
    return {
        "id": str(row["id"]),
        "anthropicEnabled": row["anthropicEnabled"],
        "anthropicApiKeyConfigured": bool(row["anthropicApiKey"]),
        "anthropicApiKeyHint": _hint(row["anthropicApiKey"]),
        "anthropicModel": row["anthropicModel"],
        "anthropicMaxOutputTokens": row["anthropicMaxOutputTokens"],
        "geminiEnabled": row["geminiEnabled"],
        "geminiApiKeyConfigured": bool(row["geminiApiKey"]),
        "geminiApiKeyHint": _hint(row["geminiApiKey"]),
        **{key: row[key] for key in TEXTS if key != "anthropicModel"},
        "geminiTranscribeMaxAttempts": row["geminiTranscribeMaxAttempts"],
        "createdAt": iso_utc(row["createdAt"]),
        "updatedAt": iso_utc(row["updatedAt"]),
    }


def _assert_platform(user: User) -> None:
    if user.type != "ADMIN":
        raise forbidden("AI provider settings are managed by platform administrators.")


def update_providers(engine, user: User, dto: dict) -> dict:
    with engine.begin() as conn:
        _assert_platform(user)
        row = global_row(conn)
        changes = {k: v.strip() if isinstance(v, str) else v
                   for k, v in dto.items() if k not in SECRETS}
        for key in SECRETS:
            value = dto.get(key)
            if isinstance(value, str) and value.strip():
                changes[key] = encrypt_secret(value.strip())
        return provider_response(store.save_row(conn, PROVIDERS, row, changes))


def _toggles(known: tuple, values: dict) -> dict:
    return {key: True if values.get(key) is None else values[key] for key in known}


def reporting_response(row) -> dict:
    return {
        "id": str(row["id"]),
        "tenantId": str(row["tenantId"]),
        "enabled": row["enabled"],
        "dataScopes": _toggles(SCOPES, row["dataScopes"] or {}),
        "featureToggles": _toggles(FEATURES, row["featureToggles"] or {}),
        "createdAt": iso_utc(row["createdAt"]),
        "updatedAt": iso_utc(row["updatedAt"]),
    }


def reporting_row(conn, tenant_id: str):
    return store.get_or_create(conn, REPORTING, tenant_id, enabled=True,
                              dataScopes=_toggles(SCOPES, {}),
                              featureToggles=_toggles(FEATURES, {}))


def _assert_known(values: dict, known: tuple, unknown: str, invalid: str) -> None:
    for key, value in values.items():
        if key not in known:
            raise bad_request(unknown)
        if not isinstance(value, bool):
            raise bad_request(invalid)


def update_reporting(engine, tenant_id: str, dto: dict) -> dict:
    features = dto.get("featureToggles")
    _assert_known(dto["dataScopes"], SCOPES, "Unsupported AI reporting data scope.",
                  "Invalid AI reporting scope state.")
    _assert_known(features or {}, FEATURES, "Unsupported AI feature.",
                  "Invalid AI feature state.")
    with engine.begin() as conn:
        row = reporting_row(conn, tenant_id)
        changes = {"enabled": dto["enabled"], "dataScopes": _toggles(SCOPES, dto["dataScopes"])}
        if features is not None:
            changes["featureToggles"] = _toggles(FEATURES, features)
        return reporting_response(store.save_row(conn, REPORTING, row, changes))




def get_providers(engine, user: User) -> dict:
    with engine.begin() as conn:
        _assert_platform(user)
        return provider_response(global_row(conn))


def get_reporting(engine, tenant_id: str) -> dict:
    with engine.begin() as conn:
        return reporting_response(reporting_row(conn, tenant_id))

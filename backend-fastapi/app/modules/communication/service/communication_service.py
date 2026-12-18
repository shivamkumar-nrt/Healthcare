"""communication.service.ts and communication.mapper.ts."""

import re
from datetime import UTC, datetime, timedelta

from fastapi import Request
from sqlalchemy.engine import Engine

from app.core import mailer
from app.core.activity import log_activity
from app.common.guards.auth import User
from app.common.filters.errors import bad_request, not_found
from app.core.pagination_dates import date_filter
from app.common.interceptors.response import iso_utc
from app.core.staff_notice import default_matrix
from app.modules.communication.repository import communication_repository as repo
from app.modules.communication.service import communication_sending_service as sending
from app.modules.communication.service import communication_templates_service as templates
from app.modules.communication.entity.communication_entity import SNAPSHOT as _SNAPSHOT
from app.modules.settings.repository import base
from app.modules.settings.service.notifications import settings_for

_GSM = re.compile(
    "[A-Za-z0-9 \\n\\r@£$¥èéùìòÇØøÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ!\"#¤%&'()*+,\\-./:;<=>?¡ÄÖÑÜ§¿äöñüà"
    "^{}\\\\\\[~\\]|€]*")
_PHONE = re.compile(r"\+?[0-9][0-9\s-]{6,18}")
_EMAIL = re.compile(r"[^\s@]+@[^\s@]+\.[^\s@]+")


def sms_segments(value: str) -> int:
    if not value:
        return 0
    gsm = _GSM.fullmatch(value) is not None
    single, multi = (160, 153) if gsm else (70, 67)
    return 1 if len(value) <= single else -(-len(value) // multi)


def _summary(definition: dict, settings, rows: list) -> dict:
    event = definition["eventId"]
    defaults = default_matrix().get(event) or {}
    matrix = (settings["eventMatrix"] or {}).get(event) or {}
    enabled = settings["channelEnabled"] or {}
    channels = []
    for channel in templates.toggle_channels(definition):
        chosen = matrix.get(channel)
        stored = templates.storage_channel(definition, channel)
        channels.append({
            "channel": channel,
            "enabled": bool(defaults.get(channel) if chosen is None else chosen),
            "channelActive": bool(enabled.get(channel)),
            "customized": any(r["isActive"] and r["channel"] == stored for r in rows),
        })
    return {
        **{key: definition[key] for key in
           ("eventId", "label", "description", "category", "scheduled", "singleMessage")},
        "languages": list(definition["languages"]),
        "channels": channels,
        "updatedAt": iso_utc(max((r["updatedAt"] for r in rows), default=None)),
    }


def _content(definition: dict, channel: str, language: str, row) -> dict:
    fallback = templates.built_in(definition, channel, language) or {"subject": "", "body": ""}
    active = bool(row and row["isActive"])
    value = lambda key, default=None: default if not row or row[key] is None else row[key]
    return {
        "channel": channel,
        "language": language,
        "subject": row["subject"] if active else fallback["subject"],
        "body": row["body"] if active else fallback["body"],
        "defaultSubject": fallback["subject"],
        "defaultBody": fallback["body"],
        "hasCustom": bool(row),
        "isActive": active,
        "whatsappTemplateName": value("whatsappTemplateName"),
        "whatsappTemplateLanguage": value("whatsappTemplateLanguage"),
        "whatsappTemplateParams": value("whatsappTemplateParams", []),
        "smsDltTemplateId": value("smsDltTemplateId"),
        "updatedAt": iso_utc(value("updatedAt")),
    }


def _rows(conn, tenant_id, event: str | None = None) -> list:
    return repo.find_templates(conn, tenant_id, event)


def _definition(event: str) -> dict:
    found = templates.BY_EVENT.get(event)
    if not found:
        raise not_found("This message has no template.")
    return found


def _storage_key(key: dict) -> tuple[dict, str]:
    """The definition, and the channel the key's wording is stored under."""
    definition = _definition(key["eventId"])
    if key["language"] not in definition["languages"]:
        raise bad_request(f"{definition['label']} is not available in this language.")
    allowed = templates.toggle_channels(definition) if definition["singleMessage"] \
        else definition["channels"]
    if key["channel"] not in allowed:
        raise bad_request(f"{definition['label']} is not sent on {key['channel']}.")
    return definition, templates.storage_channel(definition, key["channel"])


def list_events(engine: Engine, user: User) -> list:
    with engine.begin() as conn:
        settings = settings_for(conn, user.tenant_id)
        rows = _rows(conn, user.tenant_id)
    return [_summary(d, settings, [r for r in rows if r["eventId"] == d["eventId"]])
            for d in templates.CATALOG]


def get_event(engine: Engine, user: User, event: str) -> dict:
    definition = _definition(event)
    with engine.begin() as conn:
        settings = settings_for(conn, user.tenant_id)
        rows = _rows(conn, user.tenant_id, event)
    contents = []
    for channel in definition["channels"]:
        for language in definition["languages"]:
            row = next((r for r in rows
                        if r["channel"] == channel and r["language"] == language), None)
            contents.append(_content(definition, channel, language, row))
    return {**_summary(definition, settings, rows),
            "variables": definition["variables"], "templates": contents}


def _find(conn, tenant_id, event: str, channel: str, language: str):
    return repo.lock_template(conn, tenant_id, event, channel, language)


def _snapshot(row) -> dict:
    return {key: row[key] for key in _SNAPSHOT}


def save_template(engine: Engine, request: Request, user: User, key: dict, dto: dict) -> dict:
    definition, channel = _storage_key(key)
    event, language = key["eventId"], key["language"]
    allowed = [v["name"] for v in definition["variables"]]
    subject_label = "Subject" if channel == "email" else "Title"
    for field, label in (("subject", subject_label), ("body", "Message")):
        message, _ = templates.validate_text(dto[field], allowed, True, label)
        if message:
            raise bad_request(message)
    params = [p.strip() for p in dto.get("whatsappTemplateParams") or []]
    params = [p for p in params if p]
    unknown = [p for p in params if p not in allowed]
    if unknown:
        names = ", ".join(f"{{{{{n}}}}}" for n in unknown)
        raise bad_request(f"WhatsApp template variables {names} are not available in this message.")

    whatsapp = channel == "whatsapp"
    name = dto.get("whatsappTemplateName") if whatsapp else None
    provider_language = None
    if name:
        provider_language = dto.get("whatsappTemplateLanguage")
        provider_language = language if provider_language is None else provider_language
    values = {
        "subject": dto["subject"].strip(),
        "body": dto["body"].replace("\r\n", "\n").strip(),
        "isActive": True if dto.get("isActive") is None else dto["isActive"],
        "whatsappTemplateName": name,
        "whatsappTemplateLanguage": provider_language,
        "whatsappTemplateParams": params if name else [],
        "smsDltTemplateId": dto.get("smsDltTemplateId") if channel == "sms" else None,
        "updatedBy": user.id,
    }
    with engine.begin() as conn:
        existing = _find(conn, user.tenant_id, event, channel, language)
        if existing:
            existing = dict(existing)
            existing["updatedBy"] = existing["updatedBy"] and str(existing["updatedBy"])
            saved = base.save_row(conn, "communication_templates", existing, values)
        else:
            saved = base.insert_row(conn, "communication_templates", {
                "tenantId": user.tenant_id, "eventId": event, "channel": channel,
                "language": language, **values})
        log_activity(conn, request, user, "UPDATE" if existing else "CREATE",
                     "communication_template", str(saved["id"]),
                     _snapshot(existing) if existing else None, _snapshot(saved))
    return _content(definition, channel, language, saved)


def reset_template(engine: Engine, request: Request, user: User, key: dict) -> dict:
    definition, channel = _storage_key(key)
    event, language = key["eventId"], key["language"]
    with engine.begin() as conn:
        existing = _find(conn, user.tenant_id, event, channel, language)
        if existing and existing["isActive"]:
            existing = dict(existing)
            existing["updatedBy"] = existing["updatedBy"] and str(existing["updatedBy"])
            saved = base.save_row(conn, "communication_templates", existing, {"isActive": False, "updatedBy": user.id})
            log_activity(conn, request, user, "UPDATE", "communication_template",
                         str(saved["id"]), _snapshot(existing), _snapshot(saved))
            existing = saved
    return _content(definition, channel, language, existing)


def preview(key: dict, dto: dict) -> dict:
    definition, _ = _storage_key(key)
    allowed = [v["name"] for v in definition["variables"]]
    checks = [
        templates.validate_text(dto["subject"], allowed, False,
                                "Subject" if key["channel"] == "email" else "Title"),
        templates.validate_text(dto["body"], allowed, False, "Message"),
    ]
    values = templates.sample_values(definition)
    body = templates.render_text(dto["body"], values)
    return {
        "subject": templates.render_text(dto["subject"], values),
        "body": body,
        "html": mailer.plain_text_html(body),
        "characterCount": len(body),
        "smsSegments": sms_segments(body),
        "unknownVariables": [name for _, unknown in checks for name in unknown],
        "error": next((message for message, _ in checks if message), None),
    }


def send_test(engine: Engine, user: User, key: dict, recipient: str) -> dict:
    definition, _ = _storage_key(key)
    email = key["channel"] == "email"
    if not (_EMAIL if email else _PHONE).fullmatch(recipient):
        raise bad_request(
            "Enter a valid email address to send the test to." if email else
            "Enter a valid mobile number (with country code) to send the test to.")
    status, reason = sending.send_template_test(
        engine, user.tenant_id, definition, key["channel"], recipient, key["language"])
    return {"status": status, "reason": sending.sanitize_reason("channel", reason)}


def set_channel(engine: Engine, request: Request, user: User, event: str, channel: str,
                enabled: bool) -> dict:
    definition = _definition(event)
    if channel not in templates.toggle_channels(definition):
        raise bad_request(f"{definition['label']} is not sent on {channel}.")
    with engine.begin() as conn:
        settings = settings_for(conn, user.tenant_id)
        matrix = settings["eventMatrix"] or {}
        current = matrix.get(event)
        matrix = {**matrix, event: {**(default_matrix().get(event) or {}), **(current or {}),
                                    channel: enabled}}
        saved = base.save_row(conn, "notification_settings", settings, {"eventMatrix": matrix})
        log_activity(conn, request, user, "UPDATE", "notification_settings", str(saved["id"]),
                     {"eventMatrix": {event: current} if current is not None else {}},
                     {"eventMatrix": {event: saved["eventMatrix"][event]}})
        rows = _rows(conn, user.tenant_id, event)
    return _summary(definition, saved, rows)


def list_logs(engine: Engine, user: User, query: dict) -> tuple:
    params = {"tenant": user.tenant_id}
    where = ['"tenantId" = :tenant', *date_filter(
        query, "createdAt", '"createdAt"', ("$gte", "$lte", "$btw"), params)]
    with engine.connect() as conn:
        rows, meta, links = repo.paginate_logs(conn, query, where, params)
    data = []
    for row in rows:
        definition = templates.BY_EVENT.get(row["eventId"])
        words = row["eventId"].replace("_", " ").strip()
        data.append({
            "id": str(row["id"]),
            "eventId": row["eventId"],
            "eventLabel": definition["label"] if definition else words[:1].upper() + words[1:],
            **{key: row[key] for key in (
                "channel", "status", "reason", "recipientMasked", "templateSource",
                "deliveryMode", "entityType", "entityId", "source")},
            "createdAt": iso_utc(row["createdAt"]),
        })
    return data, meta, links


def log_summary(engine: Engine, user: User, days: int) -> dict:
    since = datetime.now(UTC).replace(tzinfo=None) - timedelta(days=days)
    with engine.connect() as conn:
        counts = repo.status_counts(conn, user.tenant_id, since)
    return {"sent": counts.get("SENT", 0), "failed": counts.get("FAILED", 0),
            "skipped": counts.get("SKIPPED", 0)}

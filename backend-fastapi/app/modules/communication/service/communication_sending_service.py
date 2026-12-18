"""NotificationDispatchService.deliverAndLog: one channel, one attempt, one log row."""

import json
import logging
import re
from urllib.parse import quote

from sqlalchemy.engine import Connection, Engine

from app.core import dispatch, mailer
from app.common.filters.errors import ApiError
from app.modules.communication.repository import communication_repository as repo
from app.modules.communication.service import communication_templates_service as templates

logger = logging.getLogger("klinivate")
_CODE = re.compile(r"[a-z0-9_]{1,120}")
MASK = "•"


def sanitize_reason(channel: str, reason: str | None) -> str | None:
    """A reason reduced to a code that is safe to keep and show."""
    if not reason:
        return None
    trimmed = reason.strip()
    if _CODE.fullmatch(trimmed):
        return trimmed
    if re.search(r"not fully configured|not configured", trimmed, re.IGNORECASE):
        return f"{channel}_not_configured"
    if re.search(r"provider rejected", trimmed, re.IGNORECASE):
        return "provider_rejected"
    return "provider_error"


def mask_phone(value: str) -> str | None:
    raw = value.strip()
    digits = re.sub(r"[^0-9]", "", raw)
    if not digits:
        return None
    if len(digits) <= 4:
        return MASK * 4
    international = raw.startswith("+")
    code = max(0, min(3, len(digits) - 10)) if international else 0
    prefix = f"+{digits[:code]}" if international else ""
    return f"{prefix}{MASK * max(len(digits) - code - 4, 1)}{digits[-4:]}"


def mask_email(value: str) -> str | None:
    raw = value.strip()
    if not raw:
        return None
    at = raw.rfind("@")
    if at <= 0 or at == len(raw) - 1:
        return MASK * 4
    return f"{raw[0]}{MASK * 4}@{raw[at + 1:].lower()}"[:80]


def render(conn: Connection, tenant_id, definition: dict, channel: str, language: str,
           values: dict) -> dict | None:
    """The clinic's active wording, else the built-in one."""
    if not definition["singleMessage"] and channel not in definition["channels"]:
        return None
    language = templates.resolve_language(language)
    custom = repo.find_active_template(
        conn, tenant_id, definition["eventId"], templates.storage_channel(definition, channel),
        language)
    content = custom or templates.built_in(definition, channel, language)
    if not content:
        return None
    approved = None
    if channel == "whatsapp" and custom and custom["whatsappTemplateName"]:
        approved = {
            "name": custom["whatsappTemplateName"],
            "language": custom["whatsappTemplateLanguage"] or language,
            "params": [templates.render_text(f"{{{{{name}}}}}", values)
                       for name in custom["whatsappTemplateParams"] or []],
        }
    return {
        "subject": templates.render_text(content["subject"], values),
        "body": templates.render_text(content["body"], values),
        "source": "custom" if custom else "default",
        "whatsappTemplate": approved,
        "smsDltTemplateId": custom["smsDltTemplateId"] if custom and channel == "sms" else None,
    }


def _send_sms(settings: dict, recipient: str, message: str, dlt_id: str | None) -> None:
    sms, token = settings.get("sms") or {}, settings.get("smsAuthToken")
    provider = dispatch._value(sms, "provider")
    account = dispatch._value(sms, "accountSid")
    sender = dispatch._value(sms, "senderNumber")
    # Only msg91 and textlocal carry the DLT template id.
    if not (dlt_id and provider and provider != "twilio" and account and token and sender
            and recipient):
        dispatch.send_sms(settings, recipient, message)
    elif provider == "msg91":
        dispatch._post("https://control.msg91.com/api/v5/flow/", "SMS", headers={"authkey": token},
                       json={"sender": sender, "mobiles": recipient.removeprefix("+"),
                             "message": message, "template_id": dlt_id})
    else:
        dispatch._post("https://api.textlocal.in/send/", "SMS",
                       data={"apikey": token, "sender": sender, "numbers": recipient,
                             "message": message, "template_id": dlt_id})


def _send_whatsapp(settings: dict, recipient: str, message: str, approved: dict | None) -> None:
    number_id = dispatch._value(settings.get("whatsapp"), "phoneNumberId")
    token = settings.get("whatsappAccessToken")
    if not (approved and number_id and token and recipient):
        dispatch.send_whatsapp(settings, recipient, message)
        return
    template = {"name": approved["name"], "language": {"code": approved["language"]}}
    if approved["params"]:
        template["components"] = [{"type": "body", "parameters": [
            {"type": "text", "text": value} for value in approved["params"]]}]
    dispatch._post(
        f"https://graph.facebook.com/v19.0/{quote(number_id, safe='')}/messages", "WhatsApp",
        headers={"Authorization": f"Bearer {token}"},
        json={"messaging_product": "whatsapp", "to": recipient.removeprefix("+"),
              "type": "template", "template": template})


def send_template_test(engine: Engine, tenant_id, definition: dict, channel: str, recipient: str,
                       language: str) -> tuple[str, str | None]:
    """(status, raw reason). Ignores the event's switch; never raises for a failed send."""
    with engine.connect() as conn:
        settings = mailer.settings_row(conn, tenant_id)
    if not settings:
        return "SKIPPED", "notification_settings_missing"

    def rendering():
        with engine.connect() as conn:
            return render(conn, tenant_id, definition, channel, language,
                          templates.sample_values(definition))

    return deliver_and_log(
        engine, settings, tenant_id, definition["eventId"], channel, recipient,
        title="Klinivate template test", message="Klinivate template test", rendering=rendering,
        entity_type="communication_template_test", source="communication_templates")


def deliver_and_log(engine: Engine, settings: dict, tenant_id, event: str, channel: str,
                    recipient: str, *, title: str, message: str, rendering=None,
                    entity_type=None, entity_id=None, source=None) -> tuple[str, str | None]:
    """deliverAndLog for the email, SMS and WhatsApp channels."""
    rendered, status, reason = None, "SENT", None
    try:
        rendered = rendering() if rendering else None
        title = (rendered or {}).get("subject") or title
        message = (rendered or {}).get("body") or message
        if not recipient:
            status = "SKIPPED"
            reason = "missing_email_recipient" if channel == "email" else "missing_phone_recipient"
        elif channel == "email":
            with engine.connect() as conn:
                dispatch.send_email(conn, settings, recipient, title, message)
        elif channel == "sms":
            _send_sms(settings, recipient, message, (rendered or {}).get("smsDltTemplateId"))
        else:
            _send_whatsapp(settings, recipient, message, (rendered or {}).get("whatsappTemplate"))
    except (ApiError, mailer.MailError) as error:
        status, reason = "FAILED", getattr(error, "message", None) or str(error)
        logger.warning(json.dumps({"category": "notification_dispatch",
                                   "tenantId": str(tenant_id), "eventId": event,
                                   "channel": channel}))
    mode = None
    if channel == "whatsapp":
        mode = "template" if (rendered or {}).get("whatsappTemplate") else "text"
    try:
        with engine.begin() as conn:
            repo.insert_log(
                conn,
                {"t": tenant_id, "e": event, "c": channel, "s": status,
                 "r": sanitize_reason(channel, reason),
                 "m": None if not recipient else mask_email(recipient) if channel == "email"
                 else mask_phone(recipient),
                 "src": (rendered or {}).get("source", "none"), "mode": mode,
                 "et": entity_type, "ei": entity_id, "origin": source})
    except Exception:  # the log can never break a send
        logger.warning("Could not write a communication log")
    return status, reason


def send_for_event(engine: Engine, tenant_id, event: str, title: str, message: str, *,
                   email: str | None, phone: str | None, values: dict | None = None,
                   language: str | None = None, entity_type: str | None = None,
                   entity_id: str | None = None, source: str | None = None) -> None:
    """NotificationDispatchService.sendForEvent with the clinic's template values: every
    channel the clinic switched on, worded by its template, one log row each."""
    from app.core import staff_notice
    with engine.connect() as conn:
        settings = mailer.settings_row(conn, tenant_id)
    if not settings or not (email or phone):
        return
    definition = templates.BY_EVENT.get(event)

    def rendering(channel: str):
        if not definition:
            return None

        def work():
            with engine.connect() as conn:
                return render(conn, tenant_id, definition, channel, language or "en", values or {})
        return work

    for channel in ("email", "sms", "whatsapp", "push", "webhook"):
        if not staff_notice.channel_allowed(settings, event, channel):
            continue
        if channel == "webhook":
            try:  # the webhook keeps its own delivery log
                dispatch.enqueue_webhook(engine, settings, str(tenant_id), event,
                                         entity_type=entity_type, entity_id=entity_id)
            except ApiError:
                pass
        elif channel == "push":
            with engine.begin() as conn:
                repo.insert_push_skipped_log(
                    conn, {"t": tenant_id, "e": event[:60], "et": entity_type,
                           "ei": entity_id, "src": source})
        else:
            deliver_and_log(
                engine, settings, tenant_id, event, channel,
                (email if channel == "email" else phone) or "", title=title, message=message,
                rendering=rendering(channel), entity_type=entity_type, entity_id=entity_id,
                source=source)

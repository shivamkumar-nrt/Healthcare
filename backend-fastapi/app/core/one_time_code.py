"""A one-time code by the clinic's SMS, else its WhatsApp.
Port of NotificationDispatchService.sendOneTimeCode."""

import base64
import json
import logging
import re
import urllib.error
import urllib.parse
import urllib.request

from sqlalchemy import text
from sqlalchemy.engine import Engine

from app.common.filters.errors import bad_request

logger = logging.getLogger("klinivate")

_MASK = "•"


def _reason_code(channel: str, message: str) -> str:
    """sanitizeDispatchReason: provider text is never stored."""
    if re.fullmatch(r"[a-z0-9_]{1,120}", message):
        return message
    if re.search("not fully configured|not configured", message, re.IGNORECASE):
        return f"{channel}_not_configured"
    return "provider_rejected" if re.search("provider rejected", message, re.IGNORECASE) \
        else "provider_error"


def _post(url: str, headers: dict, body: bytes, channel: str) -> None:
    request = urllib.request.Request(url, data=body, headers=headers, method="POST")
    try:
        with urllib.request.urlopen(request, timeout=30):
            return
    except urllib.error.HTTPError:
        raise bad_request(f"{channel} provider rejected the request.") from None


def _value(source, key: str) -> str:
    value = (source or {}).get(key)
    return value.strip() if isinstance(value, str) else ""


def _send_sms(settings, recipient: str, message: str) -> None:
    provider = _value(settings["sms"], "provider")
    account = _value(settings["sms"], "accountSid")
    sender = _value(settings["sms"], "senderNumber")
    token = settings["smsAuthToken"]
    if not (provider and account and token and sender and recipient):
        raise bad_request("SMS channel is not fully configured.")
    form = {"Content-Type": "application/x-www-form-urlencoded"}
    if provider == "twilio":
        basic = base64.b64encode(f"{account}:{token}".encode()).decode()
        _post(
            f"https://api.twilio.com/2010-04-01/Accounts/{urllib.parse.quote(account, safe='')}"
            "/Messages.json",
            {**form, "Authorization": f"Basic {basic}"},
            urllib.parse.urlencode({"From": sender, "To": recipient, "Body": message}).encode(),
            "SMS",
        )
    elif provider == "msg91":
        _post(
            "https://control.msg91.com/api/v5/flow/",
            {"authkey": token, "Content-Type": "application/json"},
            json.dumps({"sender": sender, "mobiles": recipient.removeprefix("+"),
                        "message": message}).encode(),
            "SMS",
        )
    else:
        _post(
            "https://api.textlocal.in/send/", form,
            urllib.parse.urlencode({"apikey": token, "sender": sender, "numbers": recipient,
                                    "message": message}).encode(),
            "SMS",
        )


def _send_whatsapp(settings, recipient: str, message: str) -> None:
    number_id = _value(settings["whatsapp"], "phoneNumberId")
    token = settings["whatsappAccessToken"]
    if not (number_id and token and recipient):
        raise bad_request("WhatsApp channel is not fully configured.")
    _post(
        f"https://graph.facebook.com/v19.0/{urllib.parse.quote(number_id, safe='')}/messages",
        {"Authorization": f"Bearer {token}", "Content-Type": "application/json"},
        json.dumps({"messaging_product": "whatsapp", "to": recipient.removeprefix("+"),
                    "type": "text", "text": {"body": message}}).encode(),
        "WhatsApp",
    )


def _mask_phone(phone: str) -> str | None:
    digits = re.sub(r"\D", "", phone)
    if not digits:
        return None
    if len(digits) <= 4:
        return _MASK * 4
    code = max(0, min(3, len(digits) - 10)) if phone.startswith("+") else 0
    prefix = f"+{digits[:code]}" if phone.startswith("+") else ""
    return prefix + _MASK * max(len(digits) - code - 4, 1) + digits[-4:]


def _log(engine: Engine, tenant_id, channel: str, status: str, reason: str | None,
         phone: str) -> None:
    try:
        with engine.begin() as conn:
            conn.execute(
                text(
                    'INSERT INTO communication_logs ("tenantId", "eventId", channel, status,'
                    ' reason, "recipientMasked", "templateSource", "deliveryMode", source)'
                    " VALUES (:tenant, 'patient_one_time_code', :channel, :status, :reason,"
                    " :masked, 'none', :mode, 'otp')"
                ),
                {
                    "tenant": str(tenant_id), "channel": channel, "status": status,
                    "reason": reason,
                    "masked": _mask_phone(phone),
                    "mode": "text" if status == "SENT" and channel == "whatsapp" else None,
                },
            )
    except Exception:
        logger.warning("Communication log write failed for tenant %s", tenant_id)


def send_one_time_code(engine: Engine, tenant_id, phone: str, message: str) -> str | None:
    """'sms' or 'whatsapp' for what was really sent, else None."""
    with engine.connect() as conn:
        settings = conn.execute(
            text('SELECT * FROM notification_settings WHERE "tenantId" = :tenant'
                 ' AND "deletedAt" IS NULL'),
            {"tenant": str(tenant_id)},
        ).mappings().first()
    if not settings:
        return None
    for channel, send in (("sms", _send_sms), ("whatsapp", _send_whatsapp)):
        if not (settings["channelEnabled"] or {}).get(channel):
            continue
        try:
            send(settings, phone, message)
        except Exception as error:
            reason = getattr(error, "message", None) or str(error) or "dispatch_failed"
            reason = _reason_code(channel, reason)
            _log(engine, tenant_id, channel, "FAILED", reason, phone)
            logger.warning("One-time code by %s failed for tenant %s", channel, tenant_id)
            continue
        _log(engine, tenant_id, channel, "SENT", None, phone)
        return channel
    return None

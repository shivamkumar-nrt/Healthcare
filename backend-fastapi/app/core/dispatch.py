"""The outside channels of notification-dispatch.service.ts and the webhook delivery queue."""

import hashlib
import hmac
import json
import logging
import os
import re
import threading
import uuid
from datetime import UTC, datetime, timedelta
from urllib.parse import quote

import httpx
from sqlalchemy import text
from sqlalchemy.engine import Connection, Engine

from app.core import mailer
from app.common.filters.errors import bad_request
from app.common.interceptors.response import iso_utc

logger = logging.getLogger("klinivate")

MAX_ATTEMPTS = 5
RETRY_DELAYS = (60, 300, 900, 3600, 21600)


def _value(source: dict | None, key: str) -> str:
    value = (source or {}).get(key)
    return value.strip() if isinstance(value, str) else ""


def _environment_mailer() -> dict | None:
    host = os.environ.get("MAIL_HOST", "").strip()
    user = os.environ.get("MAIL_USERNAME", "").strip()
    password = os.environ.get("MAIL_PASSWORD")
    if not (host and user and password):
        return None
    sender = os.environ.get("MAIL_FROM_ADDRESS", "").strip()
    return {"host": host, "port": mailer.environment_port(), "ssl": False, "user": user,
            "password": password, "from_email": sender or user,
            "from_name": os.environ.get("MAIL_FROM_NAME", "").strip() or "Klinivate"}


def send_email(conn: Connection, settings: dict, recipient: str, title: str, message: str,
               *, platform_fallback: bool = True) -> None:
    unconfigured = bad_request("Email channel is not fully configured.")
    if not recipient:
        raise unconfigured
    transport = mailer.from_settings(settings, "Klinivate")
    if not transport and platform_fallback:
        transport = (mailer.from_settings(mailer.platform_settings(conn), "Klinivate")
                     or _environment_mailer())
    if not transport:
        raise unconfigured
    mailer.send(transport, recipient, title, mailer.plain_text_html(message),
                transport["from_name"], transport["from_email"])


def _post(url: str, channel: str, **request) -> None:
    try:
        response = httpx.post(url, timeout=30, **request)
    except httpx.HTTPError:
        raise mailer.MailError("fetch failed") from None
    if not response.is_success:
        raise bad_request(f"{channel} provider rejected the request.")


def send_sms(settings: dict, recipient: str, message: str) -> None:
    sms, token = settings.get("sms"), settings.get("smsAuthToken")
    provider, account = _value(sms, "provider"), _value(sms, "accountSid")
    sender = _value(sms, "senderNumber")
    if not (provider and account and token and sender and recipient):
        raise bad_request("SMS channel is not fully configured.")
    if provider == "twilio":
        _post(f"https://api.twilio.com/2010-04-01/Accounts/{quote(account, safe='')}/Messages.json",
              "SMS", auth=(account, token), data={"From": sender, "To": recipient, "Body": message})
    elif provider == "msg91":
        _post("https://control.msg91.com/api/v5/flow/", "SMS", headers={"authkey": token},
              json={"sender": sender, "mobiles": recipient.removeprefix("+"), "message": message})
    else:
        _post("https://api.textlocal.in/send/", "SMS",
              data={"apikey": token, "sender": sender, "numbers": recipient, "message": message})


def send_whatsapp(settings: dict, recipient: str, message: str) -> None:
    number_id = _value(settings.get("whatsapp"), "phoneNumberId")
    token = settings.get("whatsappAccessToken")
    if not (number_id and token and recipient):
        raise bad_request("WhatsApp channel is not fully configured.")
    _post(f"https://graph.facebook.com/v19.0/{quote(number_id, safe='')}/messages", "WhatsApp",
          headers={"Authorization": f"Bearer {token}"},
          json={"messaging_product": "whatsapp", "to": recipient.removeprefix("+"),
                "type": "text", "text": {"body": message}})


def send_push(settings: dict, token: str, title: str, message: str) -> None:
    key = settings.get("pushServerKey") or settings.get("pushServiceAccountJson")
    if not (_value(settings.get("push"), "fcmProjectId") and token and key):
        raise bad_request("Push channel is not fully configured.")
    _post("https://fcm.googleapis.com/fcm/send", "Push", headers={"Authorization": f"key={key}"},
          json={"to": token, "notification": {"title": title, "body": message}})


# -- webhook deliveries ------------------------------------------------------------------

def assert_webhook_configured(settings: dict) -> None:
    if not (_value(settings.get("webhook"), "url") and settings.get("webhookSigningSecret")):
        raise bad_request("Webhook channel is not fully configured.")


def enqueue_webhook(engine: Engine, settings: dict, tenant_id: str, event: str, *,
                    entity_type=None, entity_id=None, source=None, summary=None) -> str:
    """Stores the delivery and sends it from a background thread."""
    assert_webhook_configured(settings)
    delivery = str(uuid.uuid4())
    payload = {
        "deliveryId": delivery, "eventId": event, "tenantId": tenant_id,
        "entityType": entity_type, "entityId": entity_id,
        "occurredAt": iso_utc(datetime.now(UTC)),
        "source": "notification_dispatch" if source is None else source,
        "summary": "Notification event triggered." if summary is None else summary,
    }
    with engine.begin() as conn:
        row_id = conn.execute(text(
            'INSERT INTO notification_webhook_deliveries ("tenantId", "eventId", "deliveryId",'
            ' "entityType", "entityId", payload, status, "attemptCount", "maxAttempts",'
            ' "nextAttemptAt") VALUES (:t, :e, :d, :et, :ei, CAST(:p AS jsonb), \'pending\', 0,'
            " :max, :now) RETURNING id"),
            {"t": tenant_id, "e": event, "d": delivery, "et": entity_type, "ei": entity_id,
             "p": json.dumps(payload), "max": MAX_ATTEMPTS, "now": datetime.now()}).scalar_one()
    start_delivery(engine, str(row_id))
    return str(row_id)


def start_delivery(engine: Engine, row_id: str) -> None:
    threading.Thread(target=deliver_one, args=(engine, row_id), daemon=True).start()


def _finish(engine: Engine, row_id, values: dict) -> None:
    assignments = ", ".join(f'"{k}" = :{k}' for k in values)
    with engine.begin() as conn:
        conn.execute(text(f"UPDATE notification_webhook_deliveries SET {assignments}"
                          " WHERE id = :_id"), {**values, "_id": row_id})


def deliver_one(engine: Engine, row_id: str) -> None:
    try:
        _deliver(engine, row_id)
    except Exception as error:
        logger.warning("Webhook delivery %s failed: %s", row_id, type(error).__name__)


def _deliver(engine: Engine, row_id: str) -> None:
    with engine.connect() as conn:
        row = conn.execute(text('SELECT * FROM notification_webhook_deliveries WHERE id = :i'
                                ' AND "deletedAt" IS NULL'), {"i": row_id}).mappings().first()
        if not row or row["status"] not in ("pending", "retrying"):
            return
        settings = mailer.settings_row(conn, row["tenantId"])
    failed = {"status": "failed", "responseStatus": None, "responseSnippet": None,
              "nextAttemptAt": None}
    if not settings:
        _finish(engine, row_id, failed | {"errorSnippet": "settings_not_found"})
        return
    assert_webhook_configured(settings)
    webhook = settings["webhook"]
    match = re.match(r"\s*[+-]?\d+", str(webhook.get("timeoutSeconds")))
    timeout = (int(match[0]) if match else 0) or 5
    body = json.dumps(row["payload"], separators=(",", ":"), ensure_ascii=False)
    stamp = iso_utc(datetime.now(UTC))
    signature = hmac.new(settings["webhookSigningSecret"].encode(), f"{stamp}.{body}".encode(),
                         hashlib.sha256).hexdigest()
    attempts = row["attemptCount"] + 1
    tried = {"attemptCount": attempts, "lastAttemptAt": datetime.now()}
    status, reason = None, "network_error"
    try:
        response = httpx.post(
            _value(webhook, "url"), content=body.encode(), timeout=timeout, follow_redirects=True,
            headers={"Content-Type": "application/json",
                     "X-Klinivate-Delivery": str(row["deliveryId"]),
                     "X-Klinivate-Event": row["eventId"], "X-Klinivate-Timestamp": stamp,
                     "X-Klinivate-Signature": f"sha256={signature}"})
    except httpx.TimeoutException:
        reason = "timeout"
    except (httpx.HTTPError, httpx.InvalidURL):
        pass
    else:
        status, reason = response.status_code, f"HTTP {response.status_code}"
        if response.is_success:
            _finish(engine, row_id, tried | {
                "status": "delivered", "responseStatus": status, "errorSnippet": None,
                "responseSnippet": response.reason_phrase or "delivered", "nextAttemptAt": None})
            return
        if status != 429 and status < 500:
            _finish(engine, row_id, tried | failed | {"responseStatus": status,
                                                      "errorSnippet": reason})
            return
    retry = tried | {"responseStatus": status, "responseSnippet": None, "errorSnippet": reason}
    if attempts >= row["maxAttempts"]:
        retry |= {"status": "failed", "nextAttemptAt": None}
    else:
        delay = RETRY_DELAYS[min(attempts - 1, len(RETRY_DELAYS) - 1)]
        retry |= {"status": "retrying",
                  "nextAttemptAt": datetime.now() + timedelta(seconds=delay)}
    _finish(engine, row_id, retry)


def process_due_deliveries(engine: Engine) -> None:
    with engine.connect() as conn:
        due = conn.execute(text(
            "SELECT id FROM notification_webhook_deliveries WHERE status IN ('pending',"
            " 'retrying') AND \"nextAttemptAt\" <= :now AND \"deletedAt\" IS NULL"
            ' ORDER BY "nextAttemptAt", "createdAt" LIMIT 25'),
            {"now": datetime.now()}).scalars().all()
    for row_id in due:
        deliver_one(engine, str(row_id))

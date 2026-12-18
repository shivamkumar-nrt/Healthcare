"""settings/notifications: channels, event matrix, credentials, test sends and webhooks."""

import re
import uuid
from urllib.parse import urlsplit

from fastapi import Request

from app.core import dispatch, mailer
from app.core.activity import log_activity
from app.common.guards.auth import User
from app.common.filters.errors import ApiError, bad_request, not_found
from app.core.jsnum import local_iso
from app.common.interceptors.response import iso_utc
from app.core.staff_notice import default_matrix
from app.modules.settings.entity.notifications import (CHANNELS, DELIVERY_KEYS, GROUPS,
                                                         SECRET_FLAGS, TABLE)
from app.modules.settings.repository import base as store
from app.modules.settings.repository import notifications as repo
from app.modules.settings.service import base


def defaults() -> dict:
    """buildDefaultNotificationSettingsInput."""
    return {
        "channelEnabled": {c: c != "webhook" for c in CHANNELS},
        "enforceToAllBranches": False,
        "eventMatrix": default_matrix(),
        "email": {"smtpHost": "", "smtpPort": 587, "username": "", "encryption": "tls",
                  "fromName": "", "fromEmail": "", "digestFrequency": "realtime"},
        "sms": {"provider": "twilio", "accountSid": "", "senderNumber": "", "senderId": "",
                "dltTemplatePrefix": ""},
        "whatsapp": {"provider": "meta", "businessPhoneNumber": "", "phoneNumberId": "",
                     "businessAccountId": "", "webhookUrl": ""},
        "inApp": {"autoDismissAfter": "5", "sound": "default", "maxVisibleNotifications": "5",
                  "notificationRetention": "30"},
        "push": {"fcmProjectId": ""},
        "webhook": {"url": "", "description": "", "timeoutSeconds": 5},
    }


def merged_matrix(stored) -> dict:
    stored = stored or {}
    return {event: {**channels, **(stored.get(event) or {})}
            for event, channels in default_matrix().items()}


def settings_for(conn, tenant_id: str):
    """The clinic's row, created with the defaults and topped up with new events."""
    row = store.find_row(conn, TABLE, tenant_id)
    if row:
        return store.save_row(conn, TABLE, row, {"eventMatrix": merged_matrix(row["eventMatrix"])})
    return store.insert_row(conn, TABLE, {"tenantId": tenant_id, **defaults()})


def response(row) -> dict:
    fallback = defaults()

    def merged(key):
        value = row[key]
        return {**fallback[key], **value} if isinstance(value, dict) else fallback[key]

    data = {
        "id": str(row["id"]),
        "tenantId": str(row["tenantId"]),
        "channelEnabled": merged("channelEnabled"),
        "enforceToAllBranches": row["enforceToAllBranches"],
        "eventMatrix": merged("eventMatrix"),
    }
    for group in GROUPS:
        data[group] = merged(group)
    data |= {flag: bool(row[column]) for column, flag in SECRET_FLAGS.items()}
    data |= {"createdAt": iso_utc(row["createdAt"]), "updatedAt": iso_utc(row["updatedAt"])}
    return data


def _private_host(host: str) -> bool:
    if host == "localhost" or host.endswith(".localhost") or host in ("0.0.0.0", "::", "::1"):
        return True
    parts = [re.match(r"\s*\d+", p) for p in host.split(".")]
    if len(parts) == 4 and all(parts):
        first, second, *rest = (int(p[0]) for p in parts)
        if all(n <= 255 for n in (first, second, *rest)) and (
                first in (10, 127, 0) or (first == 172 and 16 <= second <= 31)
                or (first == 192 and second == 168) or (first == 169 and second == 254)):
            return True
    return host.startswith(("fc", "fd", "fe80:"))


def _assert_webhook_url(url: str) -> None:
    url = url.strip()
    if not url:
        return
    try:
        parts = urlsplit(url)
        host = (parts.hostname or "").lower()
        parts.port
    except ValueError:
        raise bad_request("Invalid webhook URL.") from None
    # NestJS compares the bracketed form for IPv6, so only the names and IPv4 ever match.
    if ":" in host:
        host = f"[{host}]"
    if (parts.scheme.lower() not in ("http", "https") or not host or parts.username
            or parts.password or _private_host(host)):
        raise bad_request("Invalid webhook URL.")


def _assert_known_matrix(dto: dict) -> None:
    for channel, enabled in dto["channelEnabled"].items():
        if channel not in CHANNELS:
            raise bad_request("Unsupported notification channel.")
        if not isinstance(enabled, bool):
            raise bad_request("Invalid notification channel state.")
    for event, channels in dto["eventMatrix"].items():
        if event not in default_matrix():
            raise bad_request("Unsupported notification event.")
        # Object.keys(): null fails, other scalars have no keys, a string has its indexes.
        if channels is None:
            raise TypeError("eventMatrix entry is null")
        if isinstance(channels, (str, list)):
            channels = {str(i): v for i, v in enumerate(channels)}
        for channel, enabled in (channels if isinstance(channels, dict) else {}).items():
            if channel not in CHANNELS:
                raise bad_request("Unsupported notification channel.")
            if not isinstance(enabled, bool):
                raise bad_request("Invalid notification event state.")


def _changes(dto: dict) -> dict:
    changes = {key: dto[key]
               for key in ("channelEnabled", "enforceToAllBranches", "eventMatrix")}
    for group, secrets in GROUPS.items():
        sent = dto[group]  # a missing section is a 500 here, as in NestJS
        changes[group] = {k: v for k, v in sent.items() if k not in secrets}
        for key, column in secrets.items():
            value = (sent.get(key) or "").strip()
            if value:
                changes[column] = value
    return changes


def update(request: Request, user: User, dto: dict) -> dict:
    with request.app.state.engine.connect() as conn:
        base.assert_own(conn, user, "admin:setting:update",
                        "tenant:settings.notifications:update")
    _assert_known_matrix(dto)
    _assert_webhook_url(dto["webhook"]["url"])
    with request.app.state.engine.begin() as conn:
        settings_for(conn, user.tenant_id)
    with request.app.state.engine.begin() as conn:
        row = settings_for(conn, user.tenant_id)
        old = response(row)
        row = store.save_row(conn, TABLE, row, _changes(dto))
        new = response(row)
        log_activity(conn, request, user, "UPDATE", "notification_setting", new["id"], old, new)
    return new


def send_test(engine, tenant_id: str, channel: str, recipient: str | None) -> None:
    with engine.connect() as conn:
        settings = mailer.settings_row(conn, tenant_id)
    if not settings:
        raise bad_request("Notification settings are not configured.")
    title = "Klinivate test notification"
    message = "This is a test notification from Klinivate."
    recipient = (recipient or "").strip()

    def fallback(group, key):
        value = (settings.get(group) or {}).get(key)
        return value.strip() if isinstance(value, str) else ""

    if channel == "email":
        with engine.connect() as conn:
            dispatch.send_email(conn, settings, recipient or fallback("email", "fromEmail"),
                                title, message, platform_fallback=False)
    elif channel == "sms":
        dispatch.send_sms(settings, recipient or fallback("sms", "senderNumber"), message)
    elif channel == "whatsapp":
        dispatch.send_whatsapp(
            settings, recipient or fallback("whatsapp", "businessPhoneNumber"), message)
    elif channel == "webhook":
        dispatch.enqueue_webhook(
            engine, settings, tenant_id, "system_maintenance", entity_type="notification_test",
            entity_id=str(uuid.uuid4()), source="notification_settings_test",
            summary="Test webhook from Klinivate notification settings.")
    else:
        dispatch.send_push(settings, recipient, title, message)


def delivery_response(row) -> dict:
    return {
        "id": str(row["id"]),
        "deliveryId": str(row["deliveryId"]),
        **{key: row[key] for key in DELIVERY_KEYS},
        "nextAttemptAt": local_iso(row["nextAttemptAt"]),
        "lastAttemptAt": local_iso(row["lastAttemptAt"]),
        "responseStatus": row["responseStatus"],
        "responseSnippet": row["responseSnippet"],
        "errorSnippet": row["errorSnippet"],
        "createdAt": iso_utc(row["createdAt"]),
        "updatedAt": iso_utc(row["updatedAt"]),
    }


def list_deliveries(engine, tenant_id: str) -> list:
    with engine.connect() as conn:
        found = repo.recent_deliveries(conn, tenant_id)
    return [delivery_response(row) for row in found]


def retry_delivery(engine, tenant_id: str, delivery_id: str) -> dict:
    with engine.begin() as conn:
        row = repo.find_delivery(conn, delivery_id, tenant_id)
        if not row:
            raise not_found("Webhook delivery not found")
        if row["status"] == "delivered":
            raise bad_request("Webhook delivery already succeeded.")
        row = repo.requeue_delivery(conn, row["id"])
    dispatch.start_delivery(engine, str(row["id"]))
    return delivery_response(row)




def assert_read(engine, user: User) -> None:
    with engine.connect() as conn:
        base.assert_own(conn, user, "admin:setting:read", "tenant:settings.notifications:read")


def get_settings(engine, user: User) -> dict:
    assert_read(engine, user)
    with engine.begin() as conn:
        return response(settings_for(conn, user.tenant_id))


def deliveries_for(engine, user: User) -> list:
    assert_read(engine, user)
    return list_deliveries(engine, user.tenant_id)


def retry_for(engine, user: User, delivery_id: str) -> dict:
    with engine.connect() as conn:
        base.assert_own(conn, user, "admin:setting:update",
                        "tenant:settings.notifications:update")
    return retry_delivery(engine, user.tenant_id, delivery_id)


def test_notification(engine, user: User, channel: str, recipient: str | None) -> None:
    with engine.connect() as conn:
        base.assert_own(conn, user, "admin:setting:update",
                        "tenant:settings.notifications:update")
    try:
        send_test(engine, user.tenant_id, channel, recipient)
    except ApiError:
        raise
    except mailer.MailError as error:
        reason = str(error).strip() or "The provider gave no reason."
        raise bad_request(f"Test {channel} failed: {reason}") from None

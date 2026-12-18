"""In-app and email notices. Ports the parts of notifications.service.ts and
notification-dispatch.service.ts that a staff notice needs.
"""

import json
import logging
import re
from datetime import UTC
from functools import lru_cache
from pathlib import Path

from sqlalchemy import text
from sqlalchemy.engine import Connection, Engine

from app.core import dispatch, mailer
from app.common.filters.errors import ApiError

logger = logging.getLogger("klinivate")
_DATA = Path(__file__).parent.parent / "data" / "notification_matrix.json"
DIRECTOR_ROLES = ("director", "owner super admin", "tenant admin")


@lru_cache
def default_matrix() -> dict:
    return json.loads(_DATA.read_text("utf-8"))


def channel_allowed(settings: dict, event: str, channel: str) -> bool:
    stored = ((settings.get("eventMatrix") or {}).get(event) or {}).get(channel)
    value = (default_matrix().get(event) or {}).get(channel) if stored is None else stored
    return bool((settings.get("channelEnabled") or {}).get(channel) and value)


def in_app_enabled(conn: Connection, tenant_id, event: str) -> bool:
    settings = mailer.settings_row(conn, tenant_id)
    if not settings:
        return bool((default_matrix().get(event) or {}).get("in_app"))
    return channel_allowed(settings, event, "in_app")


def director_ids(conn: Connection, tenant_id) -> list[str]:
    return [str(v) for v in conn.execute(text(
        'SELECT u.id FROM users u JOIN roles r ON r.id = u."roleId" AND r."deletedAt" IS NULL'
        ' WHERE u."tenantId" = :t AND u."userType" = \'TENANT\' AND u."isActive"'
        ' AND u."deletedAt" IS NULL AND lower(trim(r.name)) = ANY(:names)'),
        {"t": tenant_id, "names": list(DIRECTOR_ROLES)}).scalars()]


_INSERT = text(
    'INSERT INTO notifications (title, message, type, "entityType", "entityId", "actionLabel",'
    ' "actionUrl", "userId", "tenantId") VALUES (:title, :message, :type, :entityType, :entityId,'
    " :actionLabel, :actionUrl, :userId, :tenantId)")


def upsert_notifications(conn: Connection, payloads: list[dict], reset_read: bool = False) -> None:
    """One notification per (user, entity): a repeat updates the row it already has."""
    if not payloads:
        return
    first = payloads[0]
    if not first.get("entityType") or not first.get("entityId"):
        for payload in payloads:
            conn.execute(_INSERT, payload)
        return
    existing: dict[str, str] = {}
    duplicates = []
    for row in conn.execute(text(
            'SELECT id, "userId" FROM notifications WHERE "tenantId" = :t AND "entityType" = :et'
            ' AND "entityId" = :e AND "userId" = ANY(CAST(:u AS uuid[])) AND "deletedAt" IS NULL'
            ' ORDER BY "createdAt" DESC'),
            {"t": first["tenantId"], "et": first["entityType"], "e": first["entityId"],
             "u": [p["userId"] for p in payloads]}).mappings():
        if str(row["userId"]) in existing:
            duplicates.append(str(row["id"]))
        else:
            existing[str(row["userId"])] = str(row["id"])
    if duplicates:
        conn.execute(text('UPDATE notifications SET "deletedAt" = now(), "updatedAt" = now()'
                          " WHERE id = ANY(CAST(:ids AS uuid[]))"), {"ids": duplicates})
    for payload in payloads:
        found = existing.get(payload["userId"])
        if not found:
            conn.execute(_INSERT, payload)
            continue
        read = ', "readAt" = NULL' if reset_read else ""
        changed = " OR ".join(
            f'"{c}" IS DISTINCT FROM :{c}'
            for c in ("title", "message", "type", "actionLabel", "actionUrl"))
        if reset_read:
            changed += ' OR "readAt" IS NOT NULL'
        conn.execute(text(
            'UPDATE notifications SET title = :title, message = :message, type = :type,'
            f' "actionLabel" = :actionLabel, "actionUrl" = :actionUrl{read}'
            f" WHERE id = :id AND ({changed})"), {**payload, "id": found})


def _mask_email(value: str | None) -> str | None:
    raw = (value or "").strip()
    if not raw:
        return None
    at = raw.rfind("@")
    if at <= 0 or at == len(raw) - 1:
        return "•" * 4
    return f"{raw[0]}{'•' * 4}@{raw[at + 1:].lower()}"[:80]


def _reason_code(channel: str, reason: str | None) -> str | None:
    if not reason:
        return None
    trimmed = reason.strip()
    if re.fullmatch(r"[a-z0-9_]{1,120}", trimmed):
        return trimmed
    if re.search("not fully configured|not configured", trimmed, re.IGNORECASE):
        return f"{channel}_not_configured"
    return "provider_rejected" if re.search("provider rejected", trimmed, re.IGNORECASE) \
        else "provider_error"


def send_for_event(engine: Engine, tenant_id, event: str, title: str, message: str,
                   email: str | None, phone: str | None = None) -> None:
    """NotificationDispatchService.sendForEvent for one outside recipient."""
    with engine.connect() as conn:
        settings = mailer.settings_row(conn, tenant_id)
    if not settings:
        return
    for channel in ("email", "sms", "whatsapp", "push", "webhook"):
        if not channel_allowed(settings, event, channel):
            continue
        status, reason = "SKIPPED", None
        try:
            if channel == "email" and email:
                with engine.connect() as conn:
                    dispatch.send_email(conn, settings, email, title, message)
                status = "SENT"
            elif channel in ("sms", "whatsapp") and phone:
                send = dispatch.send_sms if channel == "sms" else dispatch.send_whatsapp
                send(settings, phone, message)
                status = "SENT"
            elif channel == "webhook":
                dispatch.enqueue_webhook(engine, settings, str(tenant_id), event)
                continue  # the webhook keeps its own delivery log
            else:
                kind = "email" if channel == "email" else "push" if channel == "push" else "phone"
                reason = f"missing_{kind}_recipient"
        except (mailer.MailError, ApiError) as error:
            if channel == "webhook":
                continue
            status, reason = "FAILED", str(error)
        with engine.begin() as conn:
            conn.execute(text(
                'INSERT INTO communication_logs ("tenantId", "eventId", channel, status, reason,'
                ' "recipientMasked", "templateSource") VALUES (:t, :e, :c, :s, :r, :m, \'none\')'),
                {"t": tenant_id, "e": event[:60], "c": channel, "s": status,
                 "r": _reason_code(channel, reason),
                 "m": _mask_email(email) if channel == "email" else None})


def notify_directors(engine: Engine, tenant_id: str, event: str, actor_id: str | None, **note) -> None:
    """notifyStaff with `directors: true`. A failed notice never fails the request."""
    try:
        with engine.begin() as conn:
            recipients = [i for i in dict.fromkeys(director_ids(conn, tenant_id)) if i != actor_id]
            if not recipients:
                return
            shown = in_app_enabled(conn, tenant_id, event)
            if shown:
                upsert_notifications(conn, [
                    {**note, "userId": user, "tenantId": tenant_id} for user in recipients
                ], reset_read=True)
        if shown:
            publish(tenant_id, recipients, "created")
        with engine.connect() as conn:
            emails = conn.execute(text(
                'SELECT email FROM users WHERE id = ANY(CAST(:ids AS uuid[])) AND "deletedAt" IS NULL'),
                {"ids": recipients}).scalars().all()
        for email in emails:
            send_for_event(engine, tenant_id, event, note["title"], note["message"], email)
    except Exception:
        logger.warning("Staff notice %s for tenant %s was not delivered", event, tenant_id,
                       exc_info=True)


def permission_user_ids(conn: Connection, tenant_id, slugs: list[str]) -> list[str]:
    return [str(v) for v in conn.execute(text(
        'SELECT DISTINCT u.id FROM users u JOIN roles r ON r.id = u."roleId" AND r."deletedAt" IS NULL'
        ' JOIN role_permissions rp ON rp."roleId" = r.id'
        ' JOIN permissions p ON p.id = rp."permissionId" AND p."deletedAt" IS NULL'
        ' WHERE u."tenantId" = :t AND u."userType" = \'TENANT\' AND u."isActive"'
        ' AND u."deletedAt" IS NULL AND p.slug = ANY(:slugs)'),
        {"t": tenant_id, "slugs": slugs}).scalars()]


def platform_admins(conn: Connection, slugs: list[str] | None = None) -> dict[str, list[str]]:
    """Active platform admins (holding one of `slugs`, when given), grouped by their tenant."""
    join = "" if slugs is None else (
        ' JOIN roles r ON r.id = u."roleId" AND r."deletedAt" IS NULL'
        ' JOIN role_permissions rp ON rp."roleId" = r.id'
        ' JOIN permissions p ON p.id = rp."permissionId" AND p."deletedAt" IS NULL'
        " AND p.slug = ANY(:slugs)")
    grouped: dict[str, list[str]] = {}
    for user_id, tenant_id in conn.execute(text(
            f'SELECT DISTINCT u.id, u."tenantId" FROM users u{join} WHERE u."userType" = \'ADMIN\''
            ' AND u."isActive" AND u."deletedAt" IS NULL AND u."tenantId" IS NOT NULL'),
            {"slugs": slugs}):
        grouped.setdefault(str(tenant_id), []).append(str(user_id))
    return grouped


def user_emails(engine: Engine, ids: list[str]) -> list[str]:
    with engine.connect() as conn:
        return conn.execute(text(
            'SELECT email FROM users WHERE id = ANY(CAST(:ids AS uuid[])) AND "isActive"'
            ' AND "deletedAt" IS NULL'), {"ids": ids}).scalars().all()


listeners: list = []  # called as (tenant_id, user_ids, reason); the notification stream registers


def publish(tenant_id: str, user_ids: list[str], reason: str, **ids) -> None:
    """`ids` may name a `notificationId` or an `announcementId`."""
    for listener in list(listeners):
        listener(tenant_id, user_ids, reason, **ids)


def send_single_email(engine: Engine, tenant_id, event: str, title: str, message: str,
                      email: str, entity_type: str, entity_id: str, source: str) -> None:
    """NotificationDispatchService.sendSingleChannel for email: one attempt, one log row."""
    with engine.connect() as conn:
        settings = mailer.settings_row(conn, tenant_id)
    if not settings or not channel_allowed(settings, event, "email"):
        return
    status, reason = "SENT", None
    try:
        with engine.connect() as conn:
            dispatch.send_email(conn, settings, email, title, message)
    except (mailer.MailError, ApiError) as error:
        status, reason = "FAILED", str(error)
    with engine.begin() as conn:
        conn.execute(text(
            'INSERT INTO communication_logs ("tenantId", "eventId", channel, status, reason,'
            ' "recipientMasked", "templateSource", "entityType", "entityId", source)'
            " VALUES (:t, :e, 'email', :s, :r, :m, 'none', :et, :ei, :src)"),
            {"t": tenant_id, "e": event[:60], "s": status, "r": _reason_code("email", reason),
             "m": _mask_email(email), "et": entity_type[:60], "ei": str(entity_id)[:120],
             "src": source[:60]})


def deliver(engine: Engine, tenant_id: str, event: str, user_ids: list[str], note: dict,
            *, reset_read: bool = False, reason: str = "created") -> None:
    """In-app notice (when the clinic has it on) plus the event email, to these users."""
    with engine.begin() as conn:
        shown = in_app_enabled(conn, tenant_id, event)
        if shown:
            upsert_notifications(conn, [
                {"entityType": None, "entityId": None, "actionLabel": None, "actionUrl": None,
                 **note, "userId": user, "tenantId": tenant_id} for user in user_ids
            ], reset_read=reset_read)
    if shown:
        publish(tenant_id, user_ids, reason)
    for email in user_emails(engine, user_ids):
        send_for_event(engine, tenant_id, event, note["title"], note["message"], email)


def subscription_lifecycle(engine: Engine, event: str, tenant_id: str, number: str, entity_id: str,
                           amount: float, currency: str, end_date, reminder_days: int = 0) -> None:
    """createSubscriptionLifecycleNotifications. `end_date` is the stored local time."""
    money = f"{currency} {amount:.2f}"
    day = f"{end_date.astimezone(UTC):%Y-%m-%d}"
    label = action = None
    if event == "invoice_paid":
        title, kind, suffix = "Invoice Payment Received", "success", "invoice_paid"
        message = f"Payment of {money} has been received for subscription {number}."
    elif event == "expiring_soon":
        title, kind, suffix = "Subscription Expiring Soon", "warning", f"expiring_{reminder_days}"
        days = "1 day" if reminder_days == 1 else f"{reminder_days} days"
        message = f"Subscription {number} expires in {days} on {day}. Renew to avoid read-only access."
        label, action = "Manage Subscription", "/billing/subscription"
    elif event == "expired":
        title, kind, suffix = "Subscription Expired", "error", "expired"
        message = f"Subscription {number} expired on {day}. Tenant access is now read-only until renewal."
        label, action = "Renew Subscription", "/billing/subscription"
    elif event == "renewed":
        title, kind, suffix = "Subscription Renewed", "success", "renewed"
        message = f"Subscription {number} has been renewed until {day}."
    else:
        title, kind, suffix = "Subscription Overdue", "warning", "overdue"
        message = f"Subscription {number} is overdue. Outstanding amount: {money}."
    event_id = "subscription_" + {"expiring_soon": "expiring_soon", "invoice_paid": "invoice_paid",
                                  "renewed": "renewed", "expired": "expired"}.get(event, "overdue")
    reason = "updated" if event == "overdue" else "created"
    note = {"title": title, "message": message, "type": kind,
            "entityType": f"subscription_lifecycle_{suffix}", "entityId": entity_id,
            "actionLabel": label, "actionUrl": action}
    with engine.connect() as conn:
        clinic = permission_user_ids(conn, tenant_id, ["tenant:subscription:access"])
        admins = platform_admins(conn, ["admin:tenant:read"])
    if clinic:
        deliver(engine, tenant_id, event_id, clinic, note, reset_read=event == "expired",
                reason=reason)
    for admin_tenant, ids in admins.items():
        deliver(engine, admin_tenant, event_id, ids,
                note | {"actionUrl": f"/subscriptions/{entity_id}"}, reason=reason)

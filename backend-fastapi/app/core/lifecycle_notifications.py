"""Clinic and subscription lifecycle notices: the in-app rows and their emails.

The part of NotificationsService and NotificationDispatchService that signup
needs, with the live bell push and the tenant webhook channel.
"""

import html
import json
import logging
import re
import smtplib
from datetime import UTC

from sqlalchemy import text
from sqlalchemy.engine import Connection, Engine

from app.core import dispatch, mail, staff_notice
from app.core.email_templates import Rendered

logger = logging.getLogger("klinivate")

# Events signup raises; all default to email + in-app + webhook.
_DEFAULTS = {"email": True, "in_app": True, "webhook": True}


def _settings(engine: Engine, tenant_id):
    with engine.connect() as conn:
        return conn.execute(
            text('SELECT * FROM notification_settings WHERE "tenantId" = :t'
                 ' AND "deletedAt" IS NULL'), {"t": str(tenant_id)},
        ).mappings().first()


def _allowed(settings, event_id: str, channel: str) -> bool:
    chosen = ((settings["eventMatrix"] or {}).get(event_id) or {}).get(channel)
    if chosen is None:
        chosen = _DEFAULTS.get(channel)
    return bool((settings["channelEnabled"] or {}).get(channel) and chosen)


def _in_app_enabled(engine: Engine, tenant_id, event_id: str) -> bool:
    settings = _settings(engine, tenant_id)
    return _DEFAULTS["in_app"] if settings is None else _allowed(settings, event_id, "in_app")


def _upsert(conn: Connection, tenant_id, user_ids: list, content: dict, entity_id) -> None:
    """One live notice per user and entity; an existing one keeps its read state."""
    key = {"t": str(tenant_id), "type": content["entityType"], "entity": str(entity_id)}
    existing = conn.execute(
        text(
            'SELECT id, "userId" FROM notifications WHERE "tenantId" = :t AND "entityType" = :type'
            ' AND "entityId" = :entity AND CAST("userId" AS text) = ANY(:users)'
            ' AND "deletedAt" IS NULL ORDER BY "createdAt" DESC'
        ),
        {**key, "users": [str(u) for u in user_ids]},
    ).all()
    kept: dict[str, object] = {}
    for row in existing:
        if str(row.userId) not in kept:
            kept[str(row.userId)] = row.id
        else:
            conn.execute(text('UPDATE notifications SET "deletedAt" = now() WHERE id = :id'),
                         {"id": row.id})
    for user_id in user_ids:
        values = {**key, **content, "user": str(user_id)}
        if str(user_id) in kept:
            conn.execute(
                text(
                    "UPDATE notifications SET title = :title, message = :message,"
                    ' type = :kind, "actionLabel" = :actionLabel, "actionUrl" = :actionUrl,'
                    ' "updatedAt" = now() WHERE id = :id AND (title, message, type, "actionLabel",'
                    ' "actionUrl") IS DISTINCT FROM (:title, :message, :kind, :actionLabel,'
                    " :actionUrl)"
                ),
                {**values, "id": kept[str(user_id)]},
            )
        else:
            conn.execute(
                text(
                    'INSERT INTO notifications (title, message, type, "entityType", "entityId",'
                    ' "actionLabel", "actionUrl", "userId", "tenantId") VALUES (:title, :message,'
                    " :kind, :entityType, :entity, :actionLabel, :actionUrl, :user, :t)"
                ),
                values,
            )


def _email_html(value: str) -> str:
    paragraphs = re.split(r"\n{2,}", html.escape(value, quote=True).replace("&#x27;", "&#39;"))
    return "".join(
        "<p>" + re.sub(r"\*([^*\n]+)\*", r"<strong>\1</strong>", p).replace("\n", "<br>") + "</p>"
        for p in paragraphs
    )


def _log(engine: Engine, tenant_id, event_id: str, channel: str, status: str,
         reason: str | None, email: str) -> None:
    local, _, domain = email.partition("@")
    masked = f"{local[:1]}\u2022\u2022\u2022\u2022@{domain}" if domain else None
    try:
        with engine.begin() as conn:
            conn.execute(
                text(
                    'INSERT INTO communication_logs ("tenantId", "eventId", channel, status,'
                    ' reason, "recipientMasked", "templateSource") VALUES'
                    " (:t, :event, :channel, :status, :reason, :masked, 'none')"
                ),
                {"t": str(tenant_id), "event": event_id, "channel": channel, "status": status,
                 "reason": reason, "masked": masked},
            )
    except Exception:
        logger.warning("Could not write a communication log")


def _push_live(engine: Engine, emails: list[tuple]) -> None:
    """The bell push to the people who just got an in-app row (notifyTenantUsers)."""
    try:
        by_tenant: dict = {}
        for tenant_id, event_id, _title, _message, address in emails:
            if _in_app_enabled(engine, tenant_id, event_id):
                by_tenant.setdefault(str(tenant_id), set()).add(address)
        for tenant_id, addresses in by_tenant.items():
            with engine.connect() as conn:
                ids = [str(i) for i in conn.execute(
                    text('SELECT id FROM users WHERE "tenantId" = :t AND email = ANY(:a)'
                         ' AND "deletedAt" IS NULL'), {"t": tenant_id, "a": list(addresses)}
                ).scalars()]
            if ids:
                staff_notice.publish(tenant_id, ids, "created")
    except Exception as error:
        logger.warning("live notice push failed: %s", type(error).__name__)


def send_emails(engine: Engine, emails: list[tuple]) -> None:
    """(tenant_id, event_id, title, message, address). Failures are logged, never raised."""
    _push_live(engine, emails)
    for tenant_id, event_id, title, message, address in emails:
        settings = _settings(engine, tenant_id)
        if settings is None:
            continue
        if _allowed(settings, event_id, "webhook"):
            try:  # the webhook keeps its own delivery log
                dispatch.enqueue_webhook(engine, settings, str(tenant_id), event_id)
            except Exception as error:
                logger.warning("webhook for %s was not queued: %s", event_id,
                               type(error).__name__)
        for channel in ("email", "sms", "whatsapp", "push"):
            if not _allowed(settings, event_id, channel):
                continue
            status, reason = "SKIPPED", "missing_phone_recipient"
            if channel == "push":
                reason = "missing_push_recipient"
            if channel == "email":
                try:
                    mail.send(engine, address, Rendered(
                        subject=title, html=_email_html(message), from_name="",
                        reply_to=""), tenant_id)
                    status, reason = "SENT", None
                except (OSError, smtplib.SMTPException, RuntimeError):
                    logger.warning(json.dumps({
                        "category": "notification_dispatch", "tenantId": str(tenant_id),
                        "eventId": event_id, "channel": channel}))
                    status, reason = "FAILED", "email_delivery_failed"
            _log(engine, tenant_id, event_id, channel, status, reason, address)


def _emails_for(conn: Connection, tenant_id, user_ids, event_id, content) -> list[tuple]:
    addresses = conn.execute(
        text('SELECT email FROM users WHERE CAST(id AS text) = ANY(:ids) AND "isActive"'
             ' AND "deletedAt" IS NULL'), {"ids": [str(u) for u in user_ids]},
    ).scalars()
    return [(tenant_id, event_id, content["title"], content["message"], a) for a in addresses]


def _notify(engine: Engine, conn: Connection, tenant_id, user_ids, event_id, content,
            entity_id) -> list[tuple]:
    if _in_app_enabled(engine, tenant_id, event_id):
        _upsert(conn, tenant_id, user_ids, content, entity_id)
    return _emails_for(conn, tenant_id, user_ids, event_id, content)


def _by_tenant(rows) -> dict:
    grouped: dict = {}
    for row in rows:
        grouped.setdefault(row.tenantId, []).append(row.id)
    return grouped


def tenant_registered(engine: Engine, conn: Connection, tenant_id, tenant_name: str) -> list[tuple]:
    """In-app rows for the platform admins; returns the emails to send after commit."""
    content = {
        "title": "Tenant Registration Completed",
        "message": f"{tenant_name} has been registered. Complete plan selection and payment"
                   " to activate access.",
        "kind": "success", "entityType": "tenant_lifecycle_registered", "actionLabel": None,
        "actionUrl": f"/tenants/{tenant_id}",
    }
    admins = conn.execute(text(
        'SELECT id, "tenantId" FROM users WHERE "userType" = \'ADMIN\' AND "isActive"'
        ' AND "deletedAt" IS NULL AND "tenantId" IS NOT NULL'
    )).all()
    emails = []
    for admin_tenant, ids in _by_tenant(admins).items():
        emails += _notify(engine, conn, admin_tenant, ids, "tenant_registered", content, tenant_id)
    return emails


_WITH_PERMISSION = (
    'SELECT DISTINCT u.id, u."tenantId" FROM users u JOIN roles r ON r.id = u."roleId"'
    ' AND r."deletedAt" IS NULL JOIN role_permissions rp ON rp."roleId" = r.id'
    ' JOIN permissions p ON p.id = rp."permissionId" AND p."deletedAt" IS NULL'
    ' WHERE u."isActive" AND u."deletedAt" IS NULL AND p.slug = :slug'
)


def subscription_paid(engine: Engine, *, event: str, tenant_id, number: str, entity_id,
                      amount: float, currency: str, end_date) -> None:
    """event: invoice_paid or renewed."""
    if event == "invoice_paid":
        title = "Invoice Payment Received"
        message = f"Payment of {currency} {amount:.2f} has been received for subscription {number}."
    else:
        title = "Subscription Renewed"
        message = (f"Subscription {number} has been renewed until"
                   f" {end_date.astimezone(UTC):%Y-%m-%d}.")
    event_id = f"subscription_{event}"
    content = {
        "title": title, "message": message, "kind": "success",
        "entityType": f"subscription_lifecycle_{event}", "actionLabel": None, "actionUrl": None,
    }
    emails = []
    with engine.begin() as conn:
        staff = conn.execute(
            text(_WITH_PERMISSION + ' AND u."userType" = \'TENANT\' AND u."tenantId" = :t'),
            {"slug": "tenant:subscription:access", "t": str(tenant_id)},
        ).all()
        if staff:
            emails += _notify(engine, conn, tenant_id, [s.id for s in staff], event_id, content,
                              entity_id)
        admins = conn.execute(
            text(_WITH_PERMISSION + ' AND u."userType" = \'ADMIN\' AND u."tenantId" IS NOT NULL'),
            {"slug": "admin:tenant:read"},
        ).all()
        for admin_tenant, ids in _by_tenant(admins).items():
            emails += _notify(engine, conn, admin_tenant, ids, event_id, {
                **content, "actionUrl": f"/subscriptions/{entity_id}"}, entity_id)
    send_emails(engine, emails)

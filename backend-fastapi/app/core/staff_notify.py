"""In-app and e-mail notices to clinic staff.

Port of NotificationsService.notifyStaff / notifyTenantUsers and of
NotificationDispatchService.sendForEvent: the in-app row, the live bell push to open
browsers, the e-mail/sms/whatsapp/push log rows and the tenant webhook channel.
"""

import html
import json
import logging
import os
import re
import smtplib
from email.message import EmailMessage

from sqlalchemy import bindparam, text
from sqlalchemy.engine import Connection, Engine

from app.core import dispatch, mailer, staff_notice

logger = logging.getLogger("klinivate")

# notification-settings.defaults.ts: staff events are in-app only, except these two.
_EMAIL_BY_DEFAULT = {"staff_onboarding_decision", "staff_account_changed"}
_DIRECTORS = ("director", "owner super admin", "tenant admin")


def _ids(conn: Connection, sql: str, expanding: tuple = (), **params) -> list[str]:
    query = text(sql).bindparams(*(bindparam(name, expanding=True) for name in expanding))
    return [str(value) for value in conn.execute(query, params).scalars()]


def director_ids(conn: Connection, tenant_id: str) -> list[str]:
    return _ids(
        conn,
        'SELECT u.id FROM users u JOIN roles r ON r.id = u."roleId" AND r."deletedAt" IS NULL'
        ' WHERE u."tenantId" = :tenant AND u."userType" = \'TENANT\' AND u."isActive" = true'
        ' AND u."deletedAt" IS NULL AND lower(trim(r.name)) IN :names',
        ("names",), tenant=tenant_id, names=list(_DIRECTORS),
    )


def ids_by_permission(conn: Connection, tenant_id: str, slugs: list[str]) -> list[str]:
    return _ids(
        conn,
        'SELECT DISTINCT u.id FROM users u'
        ' JOIN roles r ON r.id = u."roleId" AND r."deletedAt" IS NULL'
        ' JOIN role_permissions rp ON rp."roleId" = r.id'
        ' JOIN permissions p ON p.id = rp."permissionId" AND p."deletedAt" IS NULL'
        ' WHERE u."tenantId" = :tenant AND u."userType" = \'TENANT\' AND u."isActive" = true'
        ' AND u."deletedAt" IS NULL AND p.slug IN :slugs',
        ("slugs",), tenant=tenant_id, slugs=list(slugs),
    )


def _at_branch(conn: Connection, tenant_id: str, user_ids: list[str], branch_id: str) -> list[str]:
    return _ids(
        conn,
        'SELECT u.id FROM users u LEFT JOIN user_branch_assignments a ON a."userId" = u.id'
        ' AND a."tenantId" = :tenant WHERE u.id IN :ids AND u."deletedAt" IS NULL GROUP BY u.id'
        ' HAVING bool_or(a."branchId" = :branch) OR count(a.id) = 0',
        ("ids",), tenant=tenant_id, ids=user_ids, branch=branch_id,
    )


_DOCTOR_PATTERNS = ["%doctor%", "%dermatolog%", "%aesthetic consultant%"]


def exclude_doctor_ids(conn: Connection, tenant_id: str, user_ids: list[str]) -> list[str]:
    """excludeDoctorUserIds: drop everyone whose role is a doctor role (buildDoctorRoleSql)."""
    if not user_ids:
        return []
    doctors = set(conn.execute(
        text('SELECT u.id::text FROM users u JOIN roles r ON r.id = u."roleId"'
             ' AND r."deletedAt" IS NULL WHERE u."tenantId" = :tenant AND u."deletedAt" IS NULL'
             " AND u.id = ANY(CAST(:ids AS uuid[]))"
             " AND lower(coalesce(r.name, '')) LIKE ANY(:patterns)"),
        {"tenant": tenant_id, "ids": user_ids, "patterns": _DOCTOR_PATTERNS}).scalars())
    return [i for i in user_ids if i not in doctors]


def upsert(conn: Connection, tenant_id: str, user_ids: list[str], title: str, message: str,
           entity_type: str, entity_id: str, action_label: str | None = None,
           action_url: str | None = None, kind: str = "info") -> None:
    """One notice per person and record; raising it again marks it unread."""
    existing = conn.execute(
        text(
            'SELECT id, "userId" FROM notifications WHERE "tenantId" = :tenant'
            ' AND "entityType" = :type AND "entityId" = :entity AND "userId" IN :users'
            ' AND "deletedAt" IS NULL ORDER BY "createdAt" DESC'
        ).bindparams(bindparam("users", expanding=True)),
        {"tenant": tenant_id, "type": entity_type, "entity": entity_id, "users": user_ids},
    ).all()
    kept: dict[str, str] = {}
    duplicates = []
    for row_id, user_id in existing:
        if str(user_id) in kept:
            duplicates.append(str(row_id))
        else:
            kept[str(user_id)] = str(row_id)
    for row_id in duplicates:
        conn.execute(text('UPDATE notifications SET "deletedAt" = now() WHERE id = :id'),
                     {"id": row_id})
    values = {"title": title, "message": message, "kind": kind, "type": entity_type,
              "entity": entity_id, "label": action_label, "url": action_url, "tenant": tenant_id}
    for user_id in user_ids:
        if user_id in kept:
            conn.execute(
                text(
                    'UPDATE notifications SET title = :title, message = :message, type = :kind,'
                    ' "actionLabel" = :label, "actionUrl" = :url, "readAt" = NULL,'
                    ' "updatedAt" = now() WHERE id = :id AND (title, message, type, "actionLabel",'
                    ' "actionUrl", "readAt") IS DISTINCT FROM'
                    ' (:title, :message, :kind, :label, :url, NULL)'
                ),
                {**values, "id": kept[user_id]},
            )
        else:
            conn.execute(
                text(
                    'INSERT INTO notifications (title, message, type, "entityType", "entityId",'
                    ' "actionLabel", "actionUrl", "userId", "tenantId") VALUES (:title, :message,'
                    " :kind, :type, :entity, :label, :url, :user, :tenant)"
                ),
                {**values, "user": user_id},
            )


def notify_tenant_users(conn: Connection, tenant_id: str, user_ids: list, **notice) -> None:
    ids = list(dict.fromkeys(str(i) for i in user_ids if i))
    if ids:
        upsert(conn, tenant_id, ids, **notice)
        staff_notice.publish(tenant_id, ids, "created")  # after the caller's commit in practice


def notify_staff(engine: Engine, tenant_id: str, event_id: str, *, title: str, message: str,
                 entity_type: str, entity_id: str, user_ids=(), permission_slugs=(),
                 directors: bool = False, branch_id: str | None = None,
                 actor_user_id: str | None = None, include_actor: bool = False,
                 broadcast_excludes_doctors: bool = False, action_label: str | None = None, action_url: str | None = None,
                 kind: str = "info") -> None:
    """Never raises: a notice that cannot be delivered must not fail the change."""
    try:
        with engine.begin() as conn:
            named = [str(i) for i in user_ids if i]
            broadcast = []
            if permission_slugs:
                broadcast += ids_by_permission(conn, tenant_id, permission_slugs)
            if directors:
                broadcast += director_ids(conn, tenant_id)
            if branch_id and broadcast:
                broadcast = _at_branch(conn, tenant_id, list(dict.fromkeys(broadcast)), branch_id)
            if broadcast_excludes_doctors and broadcast:
                broadcast = exclude_doctor_ids(conn, tenant_id, list(dict.fromkeys(broadcast)))
            recipients = [i for i in dict.fromkeys(named + broadcast)
                          if include_actor or i != actor_user_id]
            if not recipients:
                return
            settings = _settings(conn, tenant_id)
            shown = _allowed(settings, event_id, "in_app") if settings else True
            if shown:
                upsert(conn, tenant_id, recipients, title, message, entity_type, entity_id,
                       action_label, action_url, kind)
        if shown:
            staff_notice.publish(tenant_id, recipients, "created")
        if settings:
            _dispatch(engine, settings, tenant_id, event_id, recipients, title, message)
    except Exception as error:
        logger.warning("Staff notice %s for %s %s was not delivered: %s",
                       event_id, entity_type, entity_id, type(error).__name__)


def _settings(conn: Connection, tenant_id: str):
    return conn.execute(
        text('SELECT "channelEnabled", "eventMatrix", email, "emailPassword"'
             ' FROM notification_settings WHERE "tenantId" = :tenant AND "deletedAt" IS NULL'),
        {"tenant": tenant_id},
    ).mappings().first()


def _allowed(settings, event_id: str, channel: str) -> bool:
    value = ((settings["eventMatrix"] or {}).get(event_id) or {}).get(channel)
    if value is None:
        value = channel == "in_app" or (channel == "email" and event_id in _EMAIL_BY_DEFAULT)
    return bool((settings["channelEnabled"] or {}).get(channel) and value)


def _dispatch(engine: Engine, settings, tenant_id: str, event_id: str, recipients: list[str],
              title: str, message: str) -> None:
    """Every outside channel the clinic switched on; staff notices only carry an e-mail."""
    with engine.connect() as conn:
        emails = conn.execute(
            text('SELECT email FROM users WHERE id IN :ids AND "isActive" = true'
                 ' AND "deletedAt" IS NULL').bindparams(bindparam("ids", expanding=True)),
            {"ids": recipients},
        ).scalars().all()
    with engine.connect() as conn:
        full = mailer.settings_row(conn, tenant_id)
    for address in emails:
        if full and staff_notice.channel_allowed(full, event_id, "webhook"):
            try:  # the webhook keeps its own delivery log
                dispatch.enqueue_webhook(engine, full, str(tenant_id), event_id)
            except Exception as error:
                logger.warning("webhook for %s was not queued: %s", event_id,
                               type(error).__name__)
        for channel in ("email", "sms", "whatsapp", "push"):
            if not _allowed(settings, event_id, channel):
                continue
            reason, status = None, "SENT"
            if channel != "email":
                kind = "push" if channel == "push" else "phone"
                status, reason = "SKIPPED", f"missing_{kind}_recipient"
            elif not address:
                status, reason = "SKIPPED", "missing_email_recipient"
            else:
                try:
                    send_email(engine, settings, address, title, message)
                except Exception as error:
                    status = "FAILED"
                    reason = ("email_not_configured" if isinstance(error, _NotConfigured)
                              else "provider_error")
                    logger.warning(json.dumps({"category": "notification_dispatch",
                                               "tenantId": tenant_id, "eventId": event_id,
                                               "channel": channel, "reason": reason}))
            _log(engine, tenant_id, event_id, channel, status, reason,
                 _mask_email(address) if channel == "email" else None)


def _log(engine, tenant_id, event_id, channel, status, reason, masked) -> None:
    try:
        with engine.begin() as conn:
            conn.execute(
                text(
                    'INSERT INTO communication_logs ("tenantId", "eventId", channel, status,'
                    ' reason, "recipientMasked", "templateSource", "deliveryMode") VALUES'
                    " (:tenant, :event, :channel, :status, :reason, :masked, 'none', :mode)"
                ),
                {"tenant": tenant_id, "event": event_id[:60], "channel": channel,
                 "status": status, "reason": reason, "masked": masked,
                 "mode": "text" if channel == "whatsapp" else None},
            )
    except Exception as error:
        logger.warning("communication log write failed: %s", type(error).__name__)


def _mask_email(value: str | None) -> str | None:
    raw = (value or "").strip()
    if not raw:
        return None
    local, at, domain = raw.rpartition("@")
    if not at or not local or not domain:
        return "•" * 4
    return f"{local[0]}{'•' * 4}@{domain.lower()}"[:80]


class _NotConfigured(Exception):
    pass


def _from_settings(row) -> tuple | None:
    config = (row and row["email"]) or {}
    read = lambda key: str(config.get(key) or "").strip()
    host, user, password = read("smtpHost"), read("username"), (row or {}).get("emailPassword")
    port = re.match(r"\s*(\d+)", read("smtpPort"))
    if not (host and port and int(port[1]) and user and password):
        return None
    return (host, int(port[1]), read("encryption") == "ssl", user, password,
            read("fromEmail") or user, read("fromName") or "Klinivate")


def _from_environment() -> tuple | None:
    env = lambda key: os.environ.get(key, "").strip()
    host, user, password = env("MAIL_HOST"), env("MAIL_USERNAME"), os.environ.get("MAIL_PASSWORD")
    if not (host and user and password):
        return None
    port = int(env("MAIL_PORT")) if env("MAIL_PORT").isdigit() else 587
    return (host, port, False, user, password, env("MAIL_FROM_ADDRESS") or user,
            env("MAIL_FROM_NAME") or "Klinivate")


def send_email(engine: Engine, settings, recipient: str, subject: str, body: str,
               attachments: list[tuple] | None = None) -> None:
    """The clinic's SMTP, else the platform's, else MAIL_*. `attachments` are
    (file name, bytes, content type)."""
    mailer = _from_settings(settings)
    if not mailer:
        with engine.connect() as conn:
            platform = conn.execute(text(
                'SELECT s.email, s."emailPassword" FROM notification_settings s JOIN tenants t'
                ' ON t.id = s."tenantId" WHERE t.type = \'admin\' AND t."deletedAt" IS NULL'
                ' AND s."deletedAt" IS NULL ORDER BY t."createdAt" LIMIT 1')).mappings().first()
        mailer = _from_settings(platform) or _from_environment()
    if not mailer:
        raise _NotConfigured()
    host, port, implicit_tls, user, password, sender, name = mailer
    paragraphs = "".join(
        "<p>" + re.sub(r"\*([^*\n]+)\*", r"<strong>\1</strong>", part).replace("\n", "<br>") + "</p>"
        for part in re.split(r"\n{2,}", html.escape(body))
    )
    message = EmailMessage()
    message["From"], message["To"], message["Subject"] = f'"{name}" <{sender}>', recipient, subject
    message.set_content(paragraphs, subtype="html")
    for filename, content, content_type in attachments or []:
        main, _, sub = (content_type or "application/octet-stream").partition("/")
        message.add_attachment(content, maintype=main, subtype=sub, filename=filename)
    connect = smtplib.SMTP_SSL if implicit_tls else smtplib.SMTP
    with connect(host, port, timeout=30) as server:
        if not implicit_tls:
            server.ehlo()
            if server.has_extn("starttls"):
                server.starttls()
        server.login(user, password)
        server.send_message(message)

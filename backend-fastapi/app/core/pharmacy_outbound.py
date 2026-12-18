"""One outside message, one log row each: NotificationDispatchService.sendSingleChannel and
pharmacy.message-log.ts. Also the letterhead the pharmacy documents print."""

import json
import logging
import re
import smtplib
from email.message import EmailMessage
from email.utils import formataddr

from sqlalchemy.engine import Connection, Engine

from app.core import dispatch, mailer
from app.common.filters.errors import ApiError
from app.core.pharmacy_common import fetch_one, insert
from app.core.staff_notice import _mask_email, _reason_code, channel_allowed

logger = logging.getLogger("klinivate")


def mask_phone(value) -> str | None:
    raw = str(value or "").strip()
    digits = re.sub(r"[^0-9]", "", raw)
    if not digits:
        return None
    if len(digits) <= 4:
        return "•" * 4
    code = max(0, min(3, len(digits) - 10)) if raw.startswith("+") else 0
    prefix = f"+{digits[:code]}" if raw.startswith("+") else ""
    return prefix + "•" * max(len(digits) - code - 4, 1) + digits[-4:]


def masked(channel: str, phone, email) -> str | None:
    if channel == "email":
        return _mask_email(email)
    return mask_phone(phone) if channel in ("sms", "whatsapp") else None


def _email_with_attachments(conn: Connection, settings: dict, recipient: str, title: str,
                            message: str, attachments: list) -> None:
    transport = (mailer.from_settings(settings, "Klinivate")
                 or mailer.from_settings(mailer.platform_settings(conn), "Klinivate")
                 or dispatch._environment_mailer())
    if not transport:
        raise ApiError(400, "Email channel is not fully configured.")
    mail = EmailMessage()
    mail["From"] = formataddr((transport["from_name"], transport["from_email"]))
    mail["To"] = recipient
    mail["Subject"] = title
    mail.set_content(mailer.plain_text_html(message), subtype="html")
    for name, content, kind in attachments:
        main, sub = kind.split("/", 1)
        mail.add_attachment(content, maintype=main, subtype=sub, filename=name)
    cls = smtplib.SMTP_SSL if transport["ssl"] else smtplib.SMTP
    try:
        with cls(transport["host"], transport["port"], timeout=30) as server:
            if not transport["ssl"]:
                server.ehlo()
                if server.has_extn("starttls"):
                    server.starttls()
                    server.ehlo()
            if transport.get("user"):
                server.login(transport["user"], transport.get("password") or "")
            server.send_message(mail)
    except (OSError, smtplib.SMTPException, ValueError) as error:
        raise mailer.MailError(str(error)) from None


def send_single(engine: Engine, tenant_id: str, event: str, channel: str, title: str,
                message: str, *, phone=None, email=None, entity_type=None, entity_id=None,
                source=None, summary=None,
                attachments: list | None = None) -> tuple[str, str | None]:
    """(status, reason). Skips without settings or with the channel off; never raises for a
    provider failure."""
    with engine.connect() as conn:
        settings = mailer.settings_row(conn, tenant_id)
    if not settings:
        return "SKIPPED", "notification_settings_missing"
    if not channel_allowed(settings, event, channel):
        return "SKIPPED", "channel_disabled"
    status, reason = "SENT", None
    try:
        if channel == "email":
            if not email:
                status, reason = "SKIPPED", "missing_email_recipient"
            else:
                with engine.connect() as conn:
                    if attachments:
                        _email_with_attachments(conn, settings, email, title, message,
                                                attachments)
                    else:
                        dispatch.send_email(conn, settings, email, title, message)
        elif channel in ("sms", "whatsapp"):
            if not phone:
                status, reason = "SKIPPED", "missing_phone_recipient"
            else:
                send = dispatch.send_sms if channel == "sms" else dispatch.send_whatsapp
                send(settings, phone, message)
        elif channel == "push":
            status, reason = "SKIPPED", "missing_push_recipient"
        else:
            dispatch.enqueue_webhook(engine, settings, tenant_id, event, entity_type=entity_type,
                                     entity_id=entity_id, source=source, summary=summary)
    except (mailer.MailError, ApiError) as error:
        status, reason = "FAILED", str(getattr(error, "message", error))
        logger.warning(json.dumps({"category": "notification_dispatch", "tenantId": tenant_id,
                                   "eventId": event, "channel": channel}))
    try:
        with engine.begin() as conn:
            insert(conn, "communication_logs", {
                "tenantId": tenant_id, "eventId": event[:60], "channel": channel,
                "status": status, "reason": _reason_code(channel, reason),
                "recipientMasked": masked(channel, phone, email), "templateSource": "none",
                "deliveryMode": "text" if channel == "whatsapp" else None,
                "entityType": (entity_type or None) and entity_type[:60],
                "entityId": str(entity_id)[:120] if entity_id else None,
                "source": source[:60] if source else None})
    except Exception as error:
        logger.warning("communication log write failed: %s", type(error).__name__)
    return status, reason


def send_and_log(engine: Engine, tenant_id: str, event: str, channel: str, title: str,
                 message: str, *, template_key: str, user_id: str | None, entity_type: str,
                 entity_id=None, branch_id=None, patient_id=None, **extra) -> tuple[str, str | None]:
    """sendAndLogPharmacyMessage: the attempt also goes to pharmacy_message_log."""
    status, reason = send_single(engine, tenant_id, event, channel, title, message,
                                 entity_type=entity_type, entity_id=entity_id, **extra)
    try:
        with engine.begin() as conn:
            insert(conn, "pharmacy_message_log", {
                "tenantId": tenant_id, "branchId": branch_id, "eventId": event,
                "templateKey": template_key[:40], "channel": channel, "status": status,
                "reason": _reason_code(channel, reason),
                "recipientMasked": masked(channel, extra.get("phone"), extra.get("email")),
                "patientId": patient_id, "entityType": entity_type[:60],
                "entityId": str(entity_id)[:120] if entity_id else None,
                "triggeredBy": "user" if user_id else "scheduler", "staffUserId": user_id})
    except Exception as error:
        logger.warning("Could not record a message attempt (%s): %s", channel,
                       type(error).__name__)
    return status, reason


def letterhead(conn: Connection, tenant_id: str) -> dict:
    """getDocumentLetterhead: the clinic-wide GST profile."""
    profile = fetch_one(conn, 'SELECT * FROM pharmacy_gst_profiles WHERE "tenantId" = :t'
                              ' AND "branchId" IS NULL AND "isActive" AND "deletedAt" IS NULL'
                              ' LIMIT 1', t=tenant_id) or {}
    address = ", ".join(p.strip() for p in (profile.get(k) for k in
                        ("addressLine", "city", "state", "pincode")) if p and p.strip())
    name = profile.get("tradeName")
    if name is None:
        name = profile.get("legalName")
    return {"clinicName": "Pharmacy" if name is None else name, "address": address or None,
            "gstin": profile.get("gstin"),
            "drugLicenses": [profile[k] for k in ("drugLicense20", "drugLicense21",
                                                  "drugLicense20B", "drugLicense21B")
                             if profile.get(k)]}

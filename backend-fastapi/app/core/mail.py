"""Sending email over SMTP. Port of MailService.

The clinic's own SMTP first, then the platform admin's, then the MAIL_*
environment. Failures raise, so a caller that waits can tell the user.
"""

import logging
import os
import re
import smtplib
import ssl
from email.message import EmailMessage
from email.utils import parseaddr

from sqlalchemy import text
from sqlalchemy.engine import Engine

from app.core import email_templates
from app.core.email_templates import clean

logger = logging.getLogger("klinivate")


def _setting(value) -> str:
    return value.strip() if isinstance(value, str) else ""


def _configured(row) -> dict | None:
    if not row:
        return None
    email = row["email"] or {}
    host, username = _setting(email.get("smtpHost")), _setting(email.get("username"))
    password = (row["emailPassword"] or "").strip()
    try:
        port = int(email.get("smtpPort"))
    except (TypeError, ValueError):
        return None
    if not host or not username or not password:
        return None
    return {
        "host": host, "port": port, "secure": _setting(email.get("encryption")) == "ssl",
        "username": username, "password": password,
        "from_email": _setting(email.get("fromEmail")) or username,
        "from_name": _setting(email.get("fromName")) or None,
    }


def _mailer(engine: Engine, tenant_id) -> dict:
    select = 'SELECT s.email, s."emailPassword" FROM notification_settings s'
    try:
        with engine.connect() as conn:
            if tenant_id:
                clinic = _configured(conn.execute(
                    text(select + ' WHERE s."tenantId" = :tenant AND s."deletedAt" IS NULL'),
                    {"tenant": str(tenant_id)},
                ).mappings().first())
                if clinic:
                    return clinic
            platform = _configured(conn.execute(
                text(
                    select + ' JOIN tenants t ON t.id = s."tenantId" WHERE t.type = \'admin\''
                    ' AND t."deletedAt" IS NULL AND s."deletedAt" IS NULL'
                    ' ORDER BY t."createdAt" LIMIT 1'
                )
            ).mappings().first())
            if platform:
                return platform
    except Exception:
        logger.warning("Could not read notification settings; using the environment SMTP")
    return {
        "host": os.environ.get("MAIL_HOST") or "localhost",
        "port": int(os.environ.get("MAIL_PORT") or 587),
        "secure": False,
        "username": os.environ.get("MAIL_USERNAME"),
        "password": os.environ.get("MAIL_PASSWORD"),
        "from_email": None,
        "from_name": None,
    }


def _recipient(original: str) -> str:
    forced = [
        address for address in (
            clean(value, 320)
            for value in re.split("[;,]", clean(os.environ.get("MAIL_FORCE_TO", ""), 2_000))
        )
        if re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", address)
    ]
    if not forced or (
        os.environ.get("NODE_ENV") == "production"
        and os.environ.get("MAIL_FORCE_TO_DISABLE_IN_PRODUCTION") == "true"
    ):
        return original
    logger.warning("Email recipient override (MAIL_FORCE_TO) is active")
    return ", ".join(forced)


def _deliver(mailer: dict, message: EmailMessage, recipients: list[str]) -> None:
    domain = os.environ.get("MAIL_FROM_ADDRESS", "").split("@")[-1].strip() or None
    context = ssl.create_default_context()
    if mailer["secure"]:
        client = smtplib.SMTP_SSL(mailer["host"], mailer["port"], domain, timeout=30,
                                  context=context)
    else:
        client = smtplib.SMTP(mailer["host"], mailer["port"], domain, timeout=30)
    with client:
        client.ehlo()
        if not mailer["secure"] and client.has_extn("starttls"):
            client.starttls(context=context)
            client.ehlo()
        if mailer["username"]:
            client.login(mailer["username"], mailer["password"] or "")
        refused = client.send_message(message, to_addrs=recipients)
        if refused:
            raise smtplib.SMTPRecipientsRefused(refused)


def send(engine: Engine, to: str, rendered: email_templates.Rendered, tenant_id=None) -> None:
    recipient = _recipient(clean(to, 320))
    mailer = _mailer(engine, tenant_id)
    name = clean(rendered.from_name, 200) or mailer["from_name"] or clean(
        os.environ.get("MAIL_FROM_NAME") or "Klinivate", 200)
    sender = clean(mailer["from_email"] or "", 320) or clean(
        email_templates.sender_address(), 320)
    if not sender:
        raise RuntimeError(
            "No sender address configured: set a From email in Settings -> Notifications"
            " or MAIL_FROM_ADDRESS."
        )
    message = EmailMessage()
    message["From"] = f'"{name.replace(chr(34), "")}" <{parseaddr(sender)[1] or sender}>'
    message["To"] = recipient
    message["Subject"] = clean(rendered.subject, 300)
    message["Reply-To"] = clean(rendered.reply_to, 320)
    message.set_content(rendered.html.strip(), subtype="html")
    _deliver(mailer, message, [a.strip() for a in recipient.split(",")])


def send_template(engine: Engine, to: str, identifier: str, context: dict,
                  tenant_id=None) -> None:
    to = clean(to, 320)
    rendered = email_templates.render(engine, identifier, tenant_id, context)
    send(engine, to, rendered, tenant_id)

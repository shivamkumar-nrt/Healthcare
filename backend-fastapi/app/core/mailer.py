"""SMTP delivery in the NestJS order: clinic settings, platform settings, MAIL_* environment."""

import html
import os
import re
import smtplib
import socket
from email.message import EmailMessage
from email.utils import formataddr

from sqlalchemy import text
from sqlalchemy.engine import Connection

DEFAULT_SENDER_NAME = "Klinivate"
TIMEOUT_SECONDS = 30


class MailError(Exception):
    pass


def settings_row(conn: Connection, tenant_id) -> dict | None:
    row = conn.execute(
        text('SELECT * FROM notification_settings WHERE "tenantId" = :t AND "deletedAt" IS NULL'),
        {"t": tenant_id},
    ).mappings().first()
    return dict(row) if row else None


def platform_settings(conn: Connection) -> dict | None:
    row = conn.execute(text(
        'SELECT s.* FROM notification_settings s JOIN tenants t ON t.id = s."tenantId"'
        " WHERE t.type = 'admin' AND t.\"deletedAt\" IS NULL AND s.\"deletedAt\" IS NULL"
        ' ORDER BY t."createdAt" LIMIT 1')).mappings().first()
    return dict(row) if row else None


def _text(value) -> str:
    return value.strip() if isinstance(value, str) else ""


def from_settings(settings: dict | None, default_name: str | None = None) -> dict | None:
    if not settings:
        return None
    email = settings.get("email") or {}
    host, username = _text(email.get("smtpHost")), _text(email.get("username"))
    password = settings.get("emailPassword") or ""
    try:
        port = int(email.get("smtpPort") or 0)
    except (TypeError, ValueError):
        port = 0
    if not (host and port and username and password):
        return None
    return {"host": host, "port": port, "ssl": _text(email.get("encryption")) == "ssl",
            "user": username, "password": password,
            "from_email": _text(email.get("fromEmail")) or username,
            "from_name": _text(email.get("fromName")) or default_name}


def environment_port() -> int:
    match = re.match(r"\s*\d+", os.environ.get("MAIL_PORT", ""))
    return int(match[0]) if match else 587


def send(mailer: dict, recipient: str, subject: str, body_html: str, from_name: str,
         from_email: str, reply_to: str | None = None) -> None:
    """Raises MailError with the wording nodemailer uses for the common failures."""
    message = EmailMessage()
    message["From"] = formataddr((from_name, from_email))
    message["To"] = recipient
    message["Subject"] = subject
    if reply_to:
        message["Reply-To"] = reply_to
    message.set_content(body_html, subtype="html")
    host, port = mailer["host"], mailer["port"]
    try:
        cls = smtplib.SMTP_SSL if mailer["ssl"] else smtplib.SMTP
        with cls(host, port, timeout=TIMEOUT_SECONDS) as server:
            if not mailer["ssl"]:
                server.ehlo()
                if server.has_extn("starttls"):
                    server.starttls()
                    server.ehlo()
            if mailer.get("user"):
                server.login(mailer["user"], mailer.get("password") or "")
            server.send_message(message)
    except ConnectionRefusedError:
        raise MailError(f"connect ECONNREFUSED {host}:{port}") from None
    except socket.gaierror:
        raise MailError(f"getaddrinfo ENOTFOUND {host}") from None
    except (OSError, smtplib.SMTPException, ValueError) as error:
        raise MailError(str(error)) from None


def plain_text_html(value: str) -> str:
    """plainTextToEmailHtml."""
    paragraphs = re.split(r"\n{2,}", html.escape(value, quote=True).replace("&#x27;", "&#39;"))
    return "".join(
        "<p>" + re.sub(r"\*([^*\n]+)\*", r"<strong>\1</strong>", p).replace("\n", "<br>") + "</p>"
        for p in paragraphs)

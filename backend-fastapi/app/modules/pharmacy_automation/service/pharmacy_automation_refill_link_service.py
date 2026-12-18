"""§6's one-tap refill confirm link of the refill reminder: issueRefillConfirmLink,
resolvePublicBaseUrl and the clinic's own reminder wording (resolveMessageTemplate)."""

import hashlib
import os
import re
import secrets
from datetime import datetime, timedelta

from sqlalchemy.engine import Connection, Engine

from app.core.pharmacy_common import insert
from app.modules.pharmacy_automation.repository import pharmacy_automation_repository as repo

REFILL_CONFIRM_TTL_DAYS = 21
EVENT = "pharmacy_refill_reminder"
_PLACEHOLDER = re.compile(r"\{\{\s*([a-zA-Z][a-zA-Z0-9_]*)\s*\}\}")


def public_base_url(conn: Connection, tenant: str) -> str | None:
    root = (os.environ.get("ROOT_DOMAIN", "").strip()
            or os.environ.get("NEXT_PUBLIC_ROOT_DOMAIN", "").strip())
    if not root:
        return None
    row = repo.tenant_slug(conn, tenant)
    slug = ((row or {}).get("slug") or "").strip()
    if not slug:
        return None
    return f"{'http' if root.startswith('localhost') else 'https'}://{slug}.{root}"


def issue_confirm_link(engine: Engine, tenant: str, patient_id, medicine: str, run_out,
                       prescription_id=None, consultation_id=None) -> str | None:
    """The raw token is returned once and never stored; only its SHA-256 is."""
    try:
        with engine.begin() as conn:
            base = public_base_url(conn, tenant)
            if not base:
                return None
            token = secrets.token_hex(32)
            insert(conn, "pharmacy_refill_confirmations", {
                "tenantId": tenant, "patientId": patient_id, "prescriptionId": prescription_id,
                "consultationId": consultation_id, "medicineName": medicine,
                "runOutDate": run_out, "tokenHash": hashlib.sha256(token.encode()).hexdigest(),
                "expiresAt": datetime.now() + timedelta(days=REFILL_CONFIRM_TTL_DAYS)})
            return f"{base}/refill/{token}"
    except Exception:
        return None


def already_linked(conn: Connection, tenant: str, patient_id, medicine: str, run_out) -> bool:
    return bool(repo.refill_confirmation(conn, tenant, patient_id, medicine, run_out))


def custom_message(conn: Connection, tenant: str, language, values: dict):
    """The clinic's active wording for this language, rendered; None when it never set one."""
    lang = "hi" if str(language or "en").strip().lower().startswith("hi") else "en"
    try:
        row = repo.reminder_template(conn, tenant, EVENT, lang)
    except Exception:
        return None
    if not row:
        return None

    def render(text):
        return _PLACEHOLDER.sub(lambda m: str(values.get(m.group(1)) or "—"), text or "")
    return render(row["subject"]), render(row["body"])

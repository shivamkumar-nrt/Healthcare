"""pharmacy.gateway.ts: signature checks, our link notes, payload parsing, money decisions."""

import hashlib
import hmac
import json
import math
import re
from datetime import datetime, timedelta

WEBHOOK_PATH = "/api/v1/pharmacy/public/payments/razorpay/webhook"
NOTE_TENANT, NOTE_KIND, NOTE_SUBJECT = "klv_tenant", "klv_kind", "klv_subject"
INVOICE_ORDER_KIND = "patient_invoice"
SUBJECTS = ("sale", "reservation")
_UUID = re.compile(r"[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}", re.I)
_SIGNATURE = re.compile(r"[0-9a-f]{64}")
_EVENT_ID = re.compile(r"[A-Za-z0-9_.:-]{1,120}")


def js_round(value: float) -> int:
    """Math.round: halves go up."""
    return math.floor(value + 0.5)


def rupees_to_paise(rupees) -> int:
    return js_round(float(rupees) * 100)


def paise_to_rupees(paise):
    value = js_round(float(paise)) / 100
    return int(value) if value == int(value) else value


def build_link_notes(tenant_id: str, kind: str, subject_id: str) -> dict:
    return {NOTE_TENANT: tenant_id, NOTE_KIND: kind, NOTE_SUBJECT: subject_id}


def read_link_notes(notes) -> dict | None:
    """Ours only: strict UUIDs and a kind we write. Nothing here is trusted yet."""
    if not isinstance(notes, dict):
        return None
    tenant, kind, subject = notes.get(NOTE_TENANT), notes.get(NOTE_KIND), notes.get(NOTE_SUBJECT)
    if not isinstance(tenant, str) or not _UUID.fullmatch(tenant):
        return None
    if not isinstance(subject, str) or not _UUID.fullmatch(subject):
        return None
    if not isinstance(kind, str) or kind not in SUBJECTS:
        return None
    return {"tenantId": tenant.lower(), "kind": kind, "subjectId": subject.lower()}


def read_invoice_order_notes(notes) -> dict | None:
    if not isinstance(notes, dict) or notes.get(NOTE_KIND) != INVOICE_ORDER_KIND:
        return None
    tenant, invoice = notes.get(NOTE_TENANT), notes.get(NOTE_SUBJECT)
    if not isinstance(tenant, str) or not _UUID.fullmatch(tenant):
        return None
    if not isinstance(invoice, str) or not _UUID.fullmatch(invoice):
        return None
    return {"tenantId": tenant.lower(), "invoiceId": invoice.lower()}


def verify_signature(raw: bytes | None, signature: str | None, secret: str | None) -> bool:
    """Hex HMAC-SHA256 of the raw bytes, compared in constant time."""
    if not raw or not secret or not signature:
        return False
    provided = signature.strip().lower()
    if not _SIGNATURE.fullmatch(provided):
        return False
    expected = hmac.new(secret.encode(), raw, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected.encode(), provided.encode())


def _string(value, maximum: int = 120) -> str | None:
    return value.strip()[:maximum] if isinstance(value, str) and value.strip() else None


def _integer(value) -> int | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    return int(value) if math.isfinite(value) else None


def _entity(payload, key: str) -> dict:
    wrapper = payload.get(key) if isinstance(payload, dict) else None
    found = wrapper.get("entity") if isinstance(wrapper, dict) else None
    return found if isinstance(found, dict) else {}


def _reject_constant(name: str):
    raise ValueError(name)


def parse_webhook(raw: bytes) -> dict | None:
    """The fields we act on; the payer's name, email and phone go no further."""
    try:
        body = json.loads(raw.decode("utf-8"), parse_constant=_reject_constant)
    except ValueError:
        return None
    if not isinstance(body, dict):
        return None
    event = _string(body.get("event"), 60)
    if not event:
        return None
    payload = body.get("payload") if isinstance(body.get("payload"), dict) else None
    link, payment, order = (_entity(payload, k) for k in ("payment_link", "payment", "order"))
    return {
        "eventType": event, "linkId": _string(link.get("id")),
        "amountPaidPaise": _integer(link.get("amount_paid")),
        "notes": read_link_notes(link.get("notes")), "paymentId": _string(payment.get("id")),
        "invoiceOrder": read_invoice_order_notes(order.get("notes"))
        or read_invoice_order_notes(payment.get("notes")),
        "orderId": _string(order.get("id")) or _string(payment.get("order_id")),
    }


def resolve_event_id(header: str | None, raw: bytes) -> str:
    trimmed = (header or "").strip()
    if trimmed and _EVENT_ID.fullmatch(trimmed):
        return trimmed
    return f"sha256:{hashlib.sha256(raw).hexdigest()}"


def reason_of(reason: str | None) -> str | None:
    trimmed = (reason or "").strip()
    return trimmed[:120] if trimmed else None


def mask_ref(value: str | None) -> str | None:
    trimmed = (value or "").strip()
    if not trimmed:
        return None
    if trimmed.startswith("sha256:"):
        return f"sha256:…{trimmed[-6:]}"
    underscore = trimmed.find("_")
    prefix = trimmed[:underscore + 1] if 0 < underscore < 8 else ""
    rest = trimmed[len(prefix):]
    if len(rest) <= 6:
        return prefix + "•" * len(rest)
    return f"{prefix}{rest[:2]}…{rest[-4:]}"


def map_link_status(status: str | None) -> str | None:
    return {"created": "created", "partially_paid": "created", "paid": "paid",
            "expired": "expired", "cancelled": "cancelled"}.get((status or "").lower())


def decide_settlement(link_amount, amount_paid_paise: int | None, due_now) -> dict:
    """How much of a link payment lands on the bill, capped at what is still owed."""
    link_paise = rupees_to_paise(link_amount)
    if amount_paid_paise is not None and amount_paid_paise != link_paise:
        return {"outcome": "mismatch"}
    received = js_round(link_paise) / 100
    due = max(0, js_round(float(due_now) * 100) / 100)
    if due <= 0:
        return {"outcome": "nothing_due", "excess": received}
    amount = min(received, due)
    return {"outcome": "record", "amount": amount,
            "excess": js_round((received - amount) * 100) / 100}


def link_reusable(link: dict, amount, now: datetime) -> bool:
    """Open, same amount and not about to lapse (ten minutes' grace)."""
    if link["status"] != "created" or not link["shortUrl"]:
        return False
    if rupees_to_paise(link["amount"]) != rupees_to_paise(amount):
        return False
    return link["expiresAt"] is None or link["expiresAt"] - now > timedelta(minutes=10)


def webhook_url(base: str | None) -> dict:
    trimmed = re.sub(r"/+$", "", (base or "").strip())
    if not trimmed or not re.match(r"https?://[^\s/]+", trimmed, re.I):
        return {"url": None, "path": WEBHOOK_PATH}
    return {"url": trimmed + WEBHOOK_PATH, "path": WEBHOOK_PATH}

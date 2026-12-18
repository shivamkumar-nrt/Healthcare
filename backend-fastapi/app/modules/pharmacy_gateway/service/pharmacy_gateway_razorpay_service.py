"""pharmacy.razorpay-client.ts: create, fetch and cancel a Payment Link.

The gateway's own error text is never passed on (it can echo key fragments).
"""

import time
from urllib.parse import quote

import httpx

from app.common.filters.errors import bad_request

LINKS_URL = "https://api.razorpay.com/v1/payment_links"
TIMEOUT = 15


def _snapshot(data) -> dict | None:
    if not isinstance(data, dict) or not isinstance(data.get("id"), str) or not data["id"]:
        return None
    captured = next((p for p in (data["payments"] if isinstance(data.get("payments"), list)
                                 else []) if isinstance(p, dict)
                     and str(p.get("status") or "") in ("captured", "paid")), None) or {}
    payment = captured.get("payment_id") if isinstance(captured.get("payment_id"), str) else (
        captured.get("id") if isinstance(captured.get("id"), str) else None)

    def number(key):
        value = data.get(key)
        return value if isinstance(value, (int, float)) and not isinstance(value, bool) else None
    return {"id": data["id"],
            "shortUrl": data["short_url"] if isinstance(data.get("short_url"), str) else None,
            "status": data["status"] if isinstance(data.get("status"), str) else None,
            "amountPaise": number("amount"), "amountPaidPaise": number("amount_paid"),
            "paymentId": payment}


def _json(response):
    try:
        return response.json()
    except ValueError:
        return None


def create_link(credentials: tuple, link: dict) -> dict:
    """POST a link. `link` carries amountPaise, currency, description, referenceId, expireBy
    (a datetime), notes, customerName and customerMobile."""
    minimum = int(time.time()) + 16 * 60  # Razorpay refuses an expiry under fifteen minutes
    expire_by = max(int(link["expireBy"].timestamp()), minimum)
    customer = {k: v for k, v in (("name", link["customerName"]),
                                  ("contact", link["customerMobile"])) if v is not None}
    try:
        response = httpx.post(LINKS_URL, auth=credentials, timeout=TIMEOUT, json={
            "amount": link["amountPaise"], "currency": link["currency"], "accept_partial": False,
            "description": link["description"], "reference_id": link["referenceId"],
            "expire_by": expire_by, "notes": link["notes"], "customer": customer,
            "notify": {"sms": bool(link["customerMobile"]), "email": False},
            "reminder_enable": True})
    except httpx.HTTPError:
        raise bad_request("The payment gateway could not be reached. Try again in a moment.") \
            from None
    if not response.is_success:
        raise bad_request("The payment gateway refused the link. Check the gateway settings.")
    snapshot = _snapshot(_json(response))
    if not snapshot or not snapshot["shortUrl"]:
        raise bad_request("The payment gateway returned a link that could not be used.")
    return snapshot


def fetch_link(credentials: tuple, link_id: str) -> dict:
    try:
        response = httpx.get(f"{LINKS_URL}/{quote(link_id, safe='')}", auth=credentials,
                             timeout=TIMEOUT)
    except httpx.HTTPError:
        raise bad_request("The payment gateway could not be reached. Try again in a moment.") \
            from None
    if not response.is_success:
        raise bad_request("The payment gateway did not return this link.")
    snapshot = _snapshot(_json(response))
    if not snapshot or snapshot["id"] != link_id:
        raise bad_request("The payment gateway returned a different link than the one asked for.")
    return snapshot


def cancel_link(credentials: tuple, link_id: str) -> bool:
    """Best effort: a link we could not cancel is still marked superseded."""
    try:
        return httpx.post(f"{LINKS_URL}/{quote(link_id, safe='')}/cancel", auth=credentials,
                          timeout=TIMEOUT).is_success
    except httpx.HTTPError:
        return False

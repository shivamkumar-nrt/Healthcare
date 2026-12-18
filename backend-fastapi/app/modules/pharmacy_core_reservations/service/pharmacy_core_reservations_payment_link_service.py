"""POST reservations/:id/payment-link: createReservationPaymentLink."""

import logging
import time

import httpx
from fastapi import Request
from sqlalchemy.engine import Engine

from app.common.filters.errors import bad_request, not_found
from app.core.pharmacy_common import assert_record_branch, entity
from app.core.pharmacy_values import round2
from app.modules.pharmacy_core_reservations.repository import pharmacy_core_reservations_repository as repo
from app.modules.pharmacy_core_reservations.service import pharmacy_core_reservations_service as service
from app.modules.pharmacy_core_reservations.entity.pharmacy_core_reservations_entity import HOLDING
from app.modules.pharmacy_gateway.service import pharmacy_gateway_rules_service as rules
from app.modules.pharmacy_gateway.service import pharmacy_gateway_service as gateway

logger = logging.getLogger("klinivate")
LINKS_URL = "https://api.razorpay.com/v1/payment_links"


def _raise_link(auth: tuple, link: dict) -> dict:
    """createRazorpayPaymentLink: the gateway's own error text is never repeated."""
    expire_by = max(int(link["expireBy"].timestamp()), int(time.time()) + 16 * 60)
    customer = {k: v for k, v in (("name", link["customerName"]),
                                  ("contact", link["customerMobile"])) if v is not None}
    try:
        response = httpx.post(LINKS_URL, auth=auth, timeout=15, json={
            "amount": link["amountPaise"], "currency": link["currency"],
            "description": link["description"], "reference_id": link["reference"],
            "notes": link["notes"], "expire_by": expire_by, "customer": customer,
            "notify": {"sms": bool(link["customerMobile"]), "email": False},
            "reminder_enable": True})
    except httpx.HTTPError:
        raise bad_request(
            "The payment gateway could not be reached. The stock is still held.") from None
    if not response.is_success:
        logger.warning("Razorpay payment link rejected with status %s.", response.status_code)
        raise bad_request("The payment gateway refused the link. The stock is still held.")
    try:
        data = response.json()
    except ValueError:
        data = None
    if not isinstance(data, dict) or not data.get("id") or not data.get("short_url"):
        raise bad_request("The payment gateway returned a link that could not be used.")
    return {"id": data["id"], "shortUrl": data["short_url"]}


def _ledger(engine: Engine, user, row: dict, amount, currency: str, link: dict) -> None:
    """recordReservationPaymentLink: best effort; the live link replaces the old one."""
    try:
        with engine.begin() as conn:
            repo.supersede_created_links(conn, user.id, row["tenantId"], row["id"])
            repo.insert_link(conn, {
                "tenantId": row["tenantId"], "branchId": row["branchId"], "provider": "razorpay",
                "subjectType": "reservation", "subjectId": row["id"],
                "subjectLabel": (row["code"] or None) and row["code"][:60],
                "providerLinkId": link["id"],
                "referenceId": (row["code"] or None) and row["code"][:40],
                "shortUrl": link["shortUrl"], "amount": amount, "currency": currency,
                "status": "created", "expiresAt": row["expiresAt"], "createdBy": user.id})
    except Exception:
        logger.warning("Payment link for reservation %s was raised but not added to the"
                       " gateway ledger.", row["id"])


def create(engine: Engine, request: Request, user, reservation_id: str) -> dict:
    with engine.connect() as conn:
        row = repo.find(conn, user.tenant_id, reservation_id)
        if not row:
            raise not_found("Reservation not found.")
        assert_record_branch(conn, user, row["branchId"])
        if row["status"] not in HOLDING:
            raise bad_request("A payment link can only be raised against a live hold.")
        if row["paymentStatus"] == "paid":
            raise bad_request("This reservation is already paid.")
        amount = round2(float(row["totalAmount"] or 0)
                        + max(0, service._delivery_charge(conn, user.tenant_id, row["id"])))
        if amount <= 0:
            raise bad_request("A payment link needs an amount greater than zero.")
    auth = gateway.credentials(engine, user.tenant_id)
    with engine.connect() as conn:
        currency = (repo.default_currency(conn, user.tenant_id) or {}).get(
            "defaultCurrency") or "INR"
    link = _raise_link(auth, {
        "amountPaise": rules.rupees_to_paise(amount), "currency": currency,
        "description": f"Pharmacy order {row['code']}", "customerName": row["customerName"],
        "customerMobile": row["customerMobile"], "expireBy": row["expiresAt"],
        "reference": row["code"],
        "notes": rules.build_link_notes(user.tenant_id, "reservation", str(row["id"]))})
    with engine.begin() as conn:
        current = repo.find(conn, user.tenant_id, reservation_id, lock=True) or row
        items = [entity(i) for i in service._items(conn, current["id"])]
        saved = service._save(conn, request, user, current, items, {
            "paymentProvider": "razorpay", "paymentLinkId": link["id"],
            "paymentLinkUrl": link["shortUrl"], "paymentStatus": "pending"})
    _ledger(engine, user, row, amount, currency, link)
    return saved

"""InvoicePaymentRecoveryService.reconcileInvoice: Razorpay is the record of what was paid."""

import logging
from datetime import UTC, datetime
from urllib.parse import quote

import httpx
from sqlalchemy.engine import Engine

from app.common.filters.errors import ApiError
from app.modules.billing.repository import billing_repository as billing_repo
from app.modules.billing.service import billing_service as billing
from app.modules.billing.service import billing_notices_service as notices
from app.modules.billing.service.billing_common_service import amount
from app.modules.patient_portal_payments.repository import patient_portal_payments_repository as repo
from app.modules.patient_portal_payments.entity.patient_portal_payments_entity import (
    RAZORPAY_API as _API, RAZORPAY_TIMEOUT as _TIMEOUT)

logger = logging.getLogger("klinivate")


def _state(status: str) -> dict:
    return {"state": "paid" if status == "paid" else "unpaid", "invoiceStatus": status}


def _get(auth: tuple, path: str) -> dict:
    response = httpx.get(_API + path, auth=auth, timeout=_TIMEOUT)
    response.raise_for_status()
    return response.json()


def _capture(auth: tuple, currency: str, payment: dict) -> bool:
    """An authorised payment left uncaptured would be refunded by Razorpay."""
    try:
        return httpx.post(f"{_API}/payments/{quote(payment['id'], safe='')}/capture", auth=auth,
                          json={"amount": payment["amount"], "currency": currency},
                          timeout=_TIMEOUT).is_success
    except httpx.HTTPError:
        return False


def _payments(auth: tuple, invoice: dict) -> list[dict]:
    """Every payment on every order: a retry makes a new order with the same receipt."""
    orders = dict.fromkeys([invoice["paymentProviderOrderId"]])
    for order in _get(auth, f"/orders?receipt={quote(invoice['invoiceNumber'], safe='')}"
                            "&count=25").get("items") or []:
        if isinstance(order.get("id"), str):
            orders[order["id"]] = None
    found = []
    for order_id in orders:
        for item in _get(auth, f"/orders/{quote(order_id, safe='')}/payments").get("items") or []:
            if not isinstance(item.get("id"), str) or not isinstance(item.get("status"), str):
                continue
            paise, method = item.get("amount"), item.get("method")
            found.append({
                "id": item["id"], "status": item["status"],
                "order": item["order_id"] if isinstance(item.get("order_id"), str) else order_id,
                "amount": int(paise) if isinstance(paise, (int, float)) else 0,
                "method": method if isinstance(method, str) else None})
    return found


def _invoice(engine: Engine, tenant: str, invoice_id: str) -> dict:
    with engine.connect() as conn:
        return billing._required(conn, tenant, invoice_id)


def _record(engine: Engine, tenant: str, invoice_id: str, payment: dict) -> None:
    """One captured payment against the invoice, once: its id is the idempotency key."""
    paid = payment["amount"] / 100
    method = (payment["method"] or "").strip() or "razorpay"
    with engine.begin() as conn:
        invoice = billing._required(conn, tenant, invoice_id, lock=True)
        if paid <= 0 or repo.payment_recorded(conn, tenant, payment["id"]):
            return
        settled = invoice["status"] in ("paid", "refunded_pending", "refunded") or (
            invoice["status"] != "cancelled" and amount(invoice["amountDue"]) <= 0)
        released = invoice["status"] == "cancelled"
        now = datetime.now(UTC)
        billing.insert(conn, "patient_payments", {
            "tenantId": tenant, "invoiceId": invoice_id, "branchId": invoice["branchId"],
            "amount": billing.money(paid), "method": method, "source": "online",
            "status": "success", "gatewayOrderId": payment["order"],
            "gatewayPaymentId": payment["id"], "gatewaySignature": None,
            "transactionReference": payment["id"], "paidAt": now, "recordedByUserId": None})
        total_paid = amount(invoice["amountPaid"]) + paid
        due = max(amount(invoice["total"]) - total_paid, 0)
        changes = {"amountPaid": billing.money(total_paid), "amountDue": billing.money(due),
                   "paymentDeadlineAt": None}
        if not settled:
            changes |= {"status": "paid" if due <= 0 else "partial", "paymentMethod": method,
                        "paidAt": now}
            if payment["order"]:
                changes["paymentProviderOrderId"] = payment["order"]
        billing.save(conn, "patient_invoices", invoice, changes)
        appointment_id = invoice["appointmentId"]
    system = billing._System(tenant)
    if settled:
        logger.warning("Second online payment on a settled invoice %s; queued for refund.",
                       invoice_id)
        billing.request_refund(engine, system, None, invoice_id, paid, "Duplicate online payment")
        return
    with engine.begin() as conn:
        appointment = billing_repo.find_appointment(
            conn, tenant, appointment_id) if appointment_id else None
        given_up = released or bool(
            appointment and appointment["status"] in ("cancelled", "no_show"))
        restored = bool(given_up and appointment and billing._restore(conn, appointment))
    if given_up and not restored:
        billing.request_refund(engine, system, None, invoice_id, paid,
                               "Payment received after the booking was released")
        return
    billing._meeting(engine, tenant, invoice_id)
    notices.payment_success(engine, invoice_id)
    billing._payment_received(engine, tenant, invoice_id)


def reconcile(engine: Engine, tenant: str, invoice_id: str) -> dict:
    invoice = _invoice(engine, tenant, invoice_id)
    if not invoice["paymentProviderOrderId"]:
        return _state(invoice["status"])
    try:
        key_id, secret, currency = billing._credentials(engine, tenant)
    except ApiError:
        return _state(invoice["status"])
    auth = (key_id, secret)
    try:
        payments = _payments(auth, invoice)
    except (httpx.HTTPError, ValueError) as error:
        logger.warning("Razorpay lookup failed for invoice %s: %s", invoice_id,
                       type(error).__name__)
        return _state(invoice["status"])
    captured = [p for p in payments if p["status"] == "captured"]
    authorised = [p for p in payments if p["status"] == "authorized"]
    captured += [p for p in authorised if _capture(auth, currency or "INR", p)]
    for payment in captured:
        _record(engine, tenant, invoice_id, payment)
    status = _invoice(engine, tenant, invoice_id)["status"]
    if captured or status == "paid":
        state = "paid"
    else:
        waiting = authorised or any(p["status"] == "created" for p in payments)
        state = "processing" if waiting else "unpaid"
    return {"state": state, "invoiceStatus": status}

"""PharmacyPaymentGatewayService: status, lists, bill links, Reconcile and the webhook."""

import logging
import os
import uuid
from datetime import UTC, datetime, timedelta

from sqlalchemy.engine import Engine

from app.core import pharmacy_auto_post
from app.core.activity import log_activity
from app.common.guards.auth import User
from app.core.branches import assert_branch_allowed
from app.common.filters.errors import ApiError, bad_request, not_found, unauthorized
from app.core.pharmacy_common import entity, find, insert, journal, num, update
from app.core.pharmacy_values import round2
from app.modules.notifications.service import notifications_notices_service as notices
from app.modules.patient_portal_payments.service import patient_portal_payments_recovery_service as recovery
from app.modules.pharmacy_core_reservations.service import pharmacy_core_reservations_service as reservations
from app.modules.pharmacy_gateway.repository import pharmacy_gateway_repository as repo
from app.modules.pharmacy_gateway.service import pharmacy_gateway_razorpay_service as razorpay
from app.modules.pharmacy_gateway.service import pharmacy_gateway_rules_service as rules
from app.modules.pharmacy_gateway.entity.pharmacy_gateway_entity import (LINKS, PAYMENT_PERMISSION, REFUND_REASON,
                                                 SALE_LINK_TTL_DAYS, STALE_CLAIM, WEBHOOK_EVENTS)
from app.modules.settings.service.payment import tenant_row

logger = logging.getLogger("klinivate")

class SystemRequest:
    """What the webhook's system context stands for: no caller, no address."""
    headers = {"user-agent": "razorpay-webhook"}
    client = None


def _default_keys() -> tuple[str, str]:
    key = os.environ.get("DEFAULT_TENANT_RAZORPAY_PUBLISHABLE_KEY", "").strip()
    secret = os.environ.get("DEFAULT_TENANT_RAZORPAY_SECRET_KEY", "").strip()
    return (key, secret) if key and secret else ("", "")


def _status_row(conn, tenant: str) -> dict:
    """The clinic's settings row, or what first use would create (never creating it)."""
    row = repo.settings_row(conn, tenant)
    if row:
        return row
    key, secret = _default_keys()
    return {"razorpayEnabled": True, "razorpayTestMode": True, "razorpayPublishableKey": key,
            "razorpaySecretKey": secret, "razorpayWebhookSecret": "", "defaultCurrency": "INR"}


def razorpay_status(conn, tenant: str) -> dict:
    row = _status_row(conn, tenant)
    configured = bool(row["razorpayPublishableKey"]) and bool(row["razorpaySecretKey"])
    key, secret = _default_keys()
    return {"enabled": bool(row["razorpayEnabled"]),
            "testMode": row["razorpayTestMode"] is not False, "keysConfigured": configured,
            "webhookSecretConfigured": bool(row["razorpayWebhookSecret"]),
            "currency": row["defaultCurrency"] or "INR",
            "usingPlatformDefaultKeys": configured and bool(key)
            and row["razorpayPublishableKey"] == key and row["razorpaySecretKey"] == secret}


def credentials(engine: Engine, tenant: str) -> tuple:
    """getRazorpayCredentialsForCheckout: the row is created on first use, even when refused."""
    with engine.begin() as conn:
        row = dict(tenant_row(conn, tenant))
    if not row["razorpayEnabled"]:
        raise bad_request("Razorpay gateway is disabled.")
    if not row["razorpayPublishableKey"] or not row["razorpaySecretKey"]:
        raise bad_request("Razorpay keys are not configured.")
    return row["razorpayPublishableKey"], row["razorpaySecretKey"]


def webhook_secret(engine: Engine, tenant: str) -> str | None:
    """findRazorpayWebhookSecret: quiet, and never creates a row for a stranger's tenant."""
    with engine.connect() as conn:
        row = repo.webhook_settings(conn, tenant)
    return row["razorpayWebhookSecret"] if row and row["razorpayEnabled"] \
        and row["razorpayWebhookSecret"] else None


# ------------------------------------------------------------------ responses

def link_response(row: dict) -> dict:
    stored = entity(row)
    return {
        "id": stored["id"], "subjectType": stored["subjectType"],
        "subjectId": stored["subjectId"], "subjectLabel": stored["subjectLabel"],
        "branchId": stored["branchId"], "provider": stored["provider"],
        "providerLinkId": stored["providerLinkId"], "shortUrl": stored["shortUrl"],
        "amount": num(row["amount"]), "currency": stored["currency"], "status": stored["status"],
        "testMode": bool(row["testMode"]),
        "amountPaid": None if row["amountPaid"] is None else num(row["amountPaid"]),
        "paidAt": stored["paidAt"], "expiresAt": stored["expiresAt"],
        "lastCheckedAt": stored["lastCheckedAt"], "createdAt": stored["createdAt"],
        "updatedAt": stored["updatedAt"]}


def event_response(row: dict) -> dict:
    """The event and object ids are masked; payloads are never stored."""
    received = entity({"createdAt": row["receivedAt"]})["createdAt"]
    processed = entity({"createdAt": row["processedAt"]})["createdAt"] \
        if row["processedAt"] else None
    return {"id": str(row["id"]), "provider": row["provider"],
            "eventRef": rules.mask_ref(row["eventId"]) or "", "eventType": row["eventType"],
            "entityRef": rules.mask_ref(row["entityRef"]), "status": row["status"],
            "reason": row["reason"], "attempts": int(row["attempts"] or 1),
            "receivedAt": received, "processedAt": processed}


def _webhook_base(conn, tenant: str) -> str | None:
    configured = os.environ.get("PAYMENT_WEBHOOK_PUBLIC_BASE_URL", "").strip()
    if configured:
        return configured
    root = (os.environ.get("ROOT_DOMAIN", "").strip()
            or os.environ.get("NEXT_PUBLIC_ROOT_DOMAIN", "").strip())
    if not root or root.startswith("localhost"):
        return None  # Razorpay cannot reach a laptop
    found = repo.tenant_slug(conn, tenant)
    slug = (found["slug"] or "").strip() if found else ""
    return f"https://{slug}.{root}" if slug else None


def status(conn, tenant: str) -> dict:
    """Booleans and a URL, never a key or secret."""
    state = razorpay_status(conn, tenant)
    hook = rules.webhook_url(_webhook_base(conn, tenant))
    return {"provider": "razorpay", "enabled": state["enabled"], "testMode": state["testMode"],
            "keysConfigured": state["keysConfigured"],
            "usingPlatformDefaultKeys": state["usingPlatformDefaultKeys"],
            "webhookSecretConfigured": state["webhookSecretConfigured"],
            "ready": state["enabled"] and state["keysConfigured"]
            and state["webhookSecretConfigured"],
            "currency": state["currency"], "webhookUrl": hook["url"],
            "webhookPath": hook["path"], "webhookEvents": list(WEBHOOK_EVENTS)}


# ------------------------------------------------------------------ settlement

def _note(conn, actor: dict, entity_type: str, entity_id, old, new) -> None:
    """writeActivity: the webhook's namespace is `system`, a person's is theirs."""
    repo.note_activity(conn, actor, entity_type, entity_id, old, new)


def _alert_refund(engine: Engine, tenant: str, reservation_id, label, amount) -> None:
    """No PHI: the hold's code and the amount only. A failed alert never fails the event."""
    hold = f"Hold {label}" if label else "A hold"
    try:
        notices.pharmacy_alert(
            engine, tenant, "pharmacy_dues_outstanding", title="Online payment needs a refund",
            message=f"{hold} was paid online (₹{round2(amount):.2f}) after it had been collected"
                    " and settled at the counter, released, cancelled or expired. The order was"
                    " not reopened — refund the customer and record it.",
            entity_type="pharmacy_reservation_refund", entity_id=str(reservation_id),
            action_url="/pharmacy/payment-gateway", action_label="Payment gateway",
            permission_slugs=[PAYMENT_PERMISSION])
    except Exception as error:
        logger.warning("Refund alert for reservation %s failed: %s.", reservation_id,
                       type(error).__name__)


def _mark_reservation_paid(engine: Engine, request, actor: dict, reservation_id,
                           reference) -> bool:
    """markReservationPaid. False when the hold was closed before the customer paid.

    The reservation is saved first and its journal entry written on a connection of its own,
    as NestJS does: a journal write that fails leaves the hold paid.
    """
    user = User(id=actor["userId"], type=actor["userType"], tenant_id=actor["tenantId"])
    try:
        with engine.begin() as conn:
            row = find(conn, reservations.TABLE, user.tenant_id, str(reservation_id), lock=True)
            if not row:
                raise not_found("Reservation not found.")
            if row["branchId"]:
                # The webhook has no caller. NestJS reads the missing user id as "any user",
                # which resolves to a clinic-wide scope: only the branch itself is checked.
                assert_branch_allowed(conn, user if user.id else User(
                    id=None, type="PATIENT", tenant_id=user.tenant_id), str(row["branchId"]))
            items = [entity(i) for i in reservations._items(conn, row["id"])]
            if row["paymentStatus"] == "paid":
                return True
            if row["status"] not in reservations.HOLDING:
                raise bad_request(f"This reservation is {row['status'].lower()} and can no"
                                  " longer take a payment.")
            before = {**entity(row), "items": items}
            saved = {**entity(update(conn, reservations.TABLE, row, {
                "paymentStatus": "paid", "paidAt": datetime.now(),
                "paymentReference": None if reference is None else reference.strip()[:120],
                "status": "Paid"})), "items": items}
        with engine.begin() as conn:
            journal(conn, request, user, "UPDATE", "pharmacy_stock_reservation", saved["id"],
                    before, saved)
        return True
    except ApiError as error:
        if error.status != 400:
            raise
        return False


def _settle_reservation_link(engine, request, link: dict, payment: dict, actor: dict) -> dict:
    if (payment["amountPaidPaise"] is not None
            and payment["amountPaidPaise"] != rules.rupees_to_paise(link["amount"])):
        return {"status": "ignored", "reason": "amount_mismatch"}
    paid = _mark_reservation_paid(engine, request, actor, link["subjectId"], payment["paymentId"])
    outcome = ({"status": "processed", "reason": "reservation_paid"} if paid
               else {"status": "processed", "reason": REFUND_REASON})
    with engine.begin() as conn:
        update(conn, LINKS, link, {"status": "paid", "providerPaymentId": payment["paymentId"],
                                   "amountPaid": float(link["amount"]),
                                   "paidAt": datetime.now(), "updatedBy": actor["userId"]})
    if not paid:
        _alert_refund(engine, link["tenantId"], link["subjectId"], link["subjectLabel"],
                      float(link["amount"]))
    return outcome


def _settle_reservation_without_ledger(engine, request, tenant: str, reservation_id,
                                       provider_link_id: str, payment: dict,
                                       actor: dict) -> dict:
    """A hold's link raised before the ledger existed: the hold itself keeps the link id."""
    with engine.connect() as conn:
        reservation = find(conn, "pharmacy_stock_reservations", tenant, reservation_id)
        if not reservation or reservation["paymentLinkId"] != provider_link_id:
            return {"status": "ignored", "reason": "unknown_link"}
        if reservation["paymentStatus"] == "paid":
            return {"status": "ignored", "reason": "already_paid"}
        charge = repo.delivery_charge(conn, tenant, reservation["id"])
        delivery = round2(max(0, float(charge["deliveryCharge"] or 0))) if charge else 0
    goods = float(reservation["totalAmount"] or 0)
    with_delivery = round2(goods + max(0, delivery))
    paise = payment["amountPaidPaise"]
    if paise is not None and paise not in (rules.rupees_to_paise(goods),
                                           rules.rupees_to_paise(with_delivery)):
        return {"status": "ignored", "reason": "amount_mismatch"}
    if not _mark_reservation_paid(engine, request, actor, reservation["id"],
                                  payment["paymentId"]):
        _alert_refund(engine, tenant, reservation["id"], reservation["code"],
                      paise / 100 if paise is not None else with_delivery)
        return {"status": "processed", "reason": REFUND_REASON}
    return {"status": "processed", "reason": "reservation_paid"}


def _settle_sale_link(engine, request, link: dict, payment: dict, actor: dict) -> dict:
    """An Online collection on the bill, written once under a lock on the link row."""
    tenant = link["tenantId"]
    with engine.begin() as conn:
        locked = find(conn, LINKS, tenant, link["id"], lock=True)
        if not locked:
            return {"status": "ignored", "reason": "unknown_link"}
        if locked["status"] == "paid":
            return {"status": "ignored", "reason": "already_paid"}
        sale = find(conn, "pharmacy_pos_sales", tenant, locked["subjectId"], lock=True)
        decision = rules.decide_settlement(
            locked["amount"], payment["amountPaidPaise"],
            float(sale["dueAmount"] or 0) if sale and sale["kind"] == "Sale" else 0)
        if decision["outcome"] == "mismatch":
            return {"status": "ignored", "reason": "amount_mismatch"}

        def mark_paid():
            update(conn, LINKS, locked, {
                "status": "paid", "providerPaymentId": payment["paymentId"],
                "amountPaid": float(locked["amount"]), "paidAt": datetime.now(),
                "updatedBy": actor["userId"]})

        if not sale or decision["outcome"] == "nothing_due":
            mark_paid()
            return {"status": "ignored",
                    "reason": "nothing_due_review_refund" if sale else "sale_missing"}
        before = {"paidAmount": num(sale["paidAmount"]), "dueAmount": num(sale["dueAmount"]),
                  "paymentStatus": sale["paymentStatus"]}
        reference = payment["paymentId"][:120] if payment["paymentId"] else None
        insert(conn, "pharmacy_pos_sale_payments", {
            "tenantId": tenant, "saleId": sale["id"], "method": "Online",
            "amount": decision["amount"], "referenceNo": reference, "entryType": "Collection",
            "collectedOn": datetime.now(UTC).date().isoformat(),
            "createdByUserId": actor["userId"]})
        paid = round2(before["paidAmount"] + decision["amount"])
        due = round2(before["dueAmount"] - decision["amount"])
        update(conn, "pharmacy_pos_sales", sale, {
            "paidAmount": paid, "dueAmount": due,
            "paymentStatus": "Paid" if due <= 0 else "Partial" if paid > 0 else "Pending"})
        mark_paid()
        # A Receipt into the Payment Gateway ledger, with the collection.
        pharmacy_auto_post.sale(conn, tenant, sale["id"], actor["userId"])
        _note(conn, actor, "pharmacy_pos_sale", sale["id"], before, {
            "paidAmount": num(paid), "dueAmount": num(due),
            "paymentStatus": sale["paymentStatus"],
            "collection": {"method": "Online", "amount": num(decision["amount"]),
                           "paymentLinkId": str(locked["id"]),
                           "excess": num(decision["excess"])}})
        return {"status": "processed", "reason": "recorded_with_excess_review"
                if decision["excess"] > 0 else "recorded"}


def settle_link_payment(engine, request, tenant: str, provider_link_id: str, payment: dict,
                        actor: dict) -> dict:
    """Shared by the webhook and Reconcile; the link is found only inside this clinic."""
    with engine.connect() as conn:
        link = repo.razorpay_link(conn, tenant, provider_link_id)
    notes = payment.get("notes")
    if not link:
        if notes and notes["kind"] == "reservation":
            return _settle_reservation_without_ledger(
                engine, request, tenant, notes["subjectId"], provider_link_id, payment, actor)
        return {"status": "ignored", "reason": "unknown_link"}
    if notes and (notes["kind"] != link["subjectType"]
                  or notes["subjectId"] != str(link["subjectId"])):
        return {"status": "ignored", "reason": "notes_do_not_match_link"}
    if link["status"] == "paid":
        return {"status": "ignored", "reason": "already_paid"}
    link = {**link, "id": str(link["id"]), "tenantId": str(link["tenantId"]),
            "subjectId": str(link["subjectId"])}
    if link["subjectType"] == "sale":
        return _settle_sale_link(engine, request, link, payment, actor)
    return _settle_reservation_link(engine, request, link, payment, actor)


# ------------------------------------------------------------------ webhook

def _claim(engine: Engine, tenant: str, event_id: str, parsed: dict, ref) -> str | None:
    """Take the event id, or None when another delivery has it. The insert is the lock."""
    with engine.begin() as conn:
        inserted = repo.insert_event(conn, tenant, event_id, parsed["eventType"], ref)
        if inserted:
            return str(inserted)
        existing = repo.event_by_id(conn, event_id)
        if not existing or str(existing["tenantId"]) != tenant:
            return None
        stale = (existing["status"] == "received" and
                 datetime.now(UTC).replace(tzinfo=None) - existing["receivedAt"] > STALE_CLAIM)
        if existing["status"] != "failed" and not stale:
            return None
        retaken = repo.retake_event(conn, existing["id"], existing["status"])
        return str(existing["id"]) if retaken.rowcount else None


def _finish(engine: Engine, claim: str, status_: str, reason: str | None) -> None:
    with engine.begin() as conn:
        repo.finish_event(conn, claim, status_, rules.reason_of(reason))


def _close_link(engine, tenant: str, provider_link_id: str, status_: str) -> dict:
    with engine.begin() as conn:
        done = repo.close_link(conn, tenant, provider_link_id, status_)
    if done.rowcount:
        return {"status": "processed", "reason": f"link_{status_}"}
    return {"status": "ignored", "reason": "link_not_open"}


def _apply(engine, request, tenant: str, parsed: dict) -> dict:
    if not parsed["linkId"]:
        return {"status": "ignored", "reason": "no_link_in_event"}
    kind = parsed["eventType"]
    if kind == "payment_link.paid":
        return settle_link_payment(
            engine, request, tenant, parsed["linkId"],
            {"amountPaidPaise": parsed["amountPaidPaise"], "paymentId": parsed["paymentId"],
             "notes": parsed["notes"]},
            {"userId": None, "userType": "TENANT", "tenantId": tenant, "namespace": "system"})
    if kind in ("payment_link.expired", "payment_link.cancelled"):
        return _close_link(engine, tenant, parsed["linkId"],
                           "expired" if kind == "payment_link.expired" else "cancelled")
    return {"status": "ignored", "reason": "event_not_handled"}


def _failed(engine, claim: str, event_id: str, parsed: dict, error: Exception,
            code: str) -> ApiError:
    try:
        _finish(engine, claim, "failed", code)
    except Exception:
        pass
    logger.warning("Razorpay event %s (%s) failed: %s.", event_id, parsed["eventType"],
                   type(error).__name__)
    return ApiError(500, "The event could not be processed.")


def _handle_invoice_order(engine, raw: bytes, signature, event_header, parsed: dict) -> dict:
    """A clinic invoice's checkout: billing asks Razorpay what was paid, the event is no amount."""
    target = parsed["invoiceOrder"]
    if not rules.verify_signature(raw, signature, webhook_secret(engine, target["tenantId"])):
        raise unauthorized()
    if parsed["eventType"] not in ("order.paid", "payment.captured", "payment.authorized"):
        return {"received": True}
    event_id = rules.resolve_event_id(event_header, raw)
    claim = _claim(engine, target["tenantId"], event_id, parsed, parsed["orderId"])
    if not claim:
        return {"received": True}
    try:
        state = recovery.reconcile(engine, target["tenantId"], target["invoiceId"])["state"]
        _finish(engine, claim, "processed", f"invoice_{state}")
        logger.info("Razorpay event %s (%s): invoice %s.", event_id, parsed["eventType"], state)
        return {"received": True}
    except Exception as error:
        raise _failed(engine, claim, event_id, parsed, error, "processing_error") from None


def handle_webhook(engine: Engine, request, raw: bytes | None, signature, event_header) -> dict:
    """Parse, find the tenant in our own notes, verify against its secret, claim, act."""
    if not raw:
        raise unauthorized()
    parsed = rules.parse_webhook(raw)
    if not parsed:
        raise unauthorized()
    if not parsed["notes"]:
        if parsed["invoiceOrder"]:
            return _handle_invoice_order(engine, raw, signature, event_header, parsed)
        return {"received": True}  # not one of ours: acknowledged, never refused
    tenant = parsed["notes"]["tenantId"]
    if not rules.verify_signature(raw, signature, webhook_secret(engine, tenant)):
        raise unauthorized()
    event_id = rules.resolve_event_id(event_header, raw)
    claim = _claim(engine, tenant, event_id, parsed, parsed["linkId"])
    if not claim:
        return {"received": True}
    try:
        outcome = _apply(engine, request, tenant, parsed)
        _finish(engine, claim, outcome["status"], outcome["reason"])
        logger.info("Razorpay event %s (%s): %s.", event_id, parsed["eventType"],
                    outcome["status"])
        return {"received": True}
    except Exception as error:
        code = ("rejected" if isinstance(error, ApiError) and error.status == 400
                else "processing_error")
        raise _failed(engine, claim, event_id, parsed, error, code) from None


# ------------------------------------------------------------------ links for a bill's due

def list_links(engine: Engine, tenant: str, query: dict, page: dict):
    where, params = ['l."tenantId" = :tenant', 'l."deletedAt" IS NULL'], {"tenant": tenant}
    for key, column in (("status", "l.status"), ("subjectType", 'l."subjectType"')):
        if query.get(key):
            where.append(f"{column} = :{key}")
            params[key] = query[key]
    if query.get("branchId"):
        where.append('(l."branchId" = :branch OR l."branchId" IS NULL)')
        params["branch"] = query["branchId"]
    with engine.connect() as conn:
        rows, meta, links = repo.paginate_links(conn, page, where, params)
    return [link_response(r) for r in rows], meta, links


def list_events(engine: Engine, tenant: str, query: dict, page: dict):
    where, params = ['e."tenantId" = :tenant'], {"tenant": tenant}
    if query.get("status"):
        where.append("e.status = :status")
        params["status"] = query["status"]
    with engine.connect() as conn:
        rows, meta, links = repo.paginate_events(conn, page, where, params)
    return [event_response(r) for r in rows], meta, links


def create_sale_link(engine: Engine, request, user: User, sale_id: str) -> dict:
    """The amount is the stored due, never a figure from the request."""
    tenant = user.tenant_id
    with engine.connect() as conn:
        state = razorpay_status(conn, tenant)
    auth = credentials(engine, tenant)
    with engine.begin() as conn:
        sale = find(conn, "pharmacy_pos_sales", tenant, sale_id, lock=True)
        if not sale:
            raise not_found("POS sale not found.")
        if sale["kind"] != "Sale":
            raise bad_request("A payment link is raised against a sale, not a correction record.")
        if sale["branchId"]:
            assert_branch_allowed(conn, user, str(sale["branchId"]))
        due = round2(float(sale["dueAmount"] or 0))
        if due <= 0:
            raise bad_request("Nothing is due on this bill.")
        now = datetime.now()
        open_ = repo.open_sale_links(conn, tenant, sale["id"])
        reusable = next((r for r in open_ if rules.link_reusable(r, due, now)), None)
        if reusable:
            return {"link": link_response(reusable), "reused": True}
        link_id = str(uuid.uuid4())
        label = (sale["invoiceNumber"] or sale["code"] or "")[:60] or None
        currency = state["currency"] or "INR"
        expires = now + timedelta(days=SALE_LINK_TTL_DAYS)
        created = razorpay.create_link(auth, {
            "amountPaise": rules.rupees_to_paise(due), "currency": currency,
            "description": f"Pharmacy bill {label or ''}".strip(), "referenceId": link_id,
            "expireBy": expires,
            "notes": rules.build_link_notes(tenant, "sale", str(sale["id"])),
            "customerName": sale["customerName"], "customerMobile": sale["customerMobile"]})
        superseded = [r["providerLinkId"] for r in open_]
        if open_:
            repo.supersede_links(conn, user.id, [str(r["id"]) for r in open_])
        saved = insert(conn, LINKS, {
            "id": link_id, "tenantId": tenant, "branchId": sale["branchId"],
            "provider": "razorpay", "subjectType": "sale", "subjectId": sale["id"],
            "subjectLabel": label, "providerLinkId": created["id"], "referenceId": link_id,
            "shortUrl": created["shortUrl"], "amount": due, "currency": currency,
            "status": "created", "testMode": state["testMode"], "expiresAt": expires,
            "createdBy": user.id})
        log_activity(conn, request, user, "CREATE", "pharmacy_payment_link", link_id, None,
                     {"saleId": str(sale["id"]), "amount": num(due),
                      "providerLinkId": created["id"], "superseded": superseded})
    for provider_link_id in superseded:
        razorpay.cancel_link(auth, provider_link_id)
    return {"link": link_response(saved), "reused": False}


# ------------------------------------------------------------------ Reconcile

def _result(link: dict, outcome: str, message: str) -> dict:
    return {"link": link_response(link), "outcome": outcome, "message": message}


def _reload(engine, link: dict) -> dict:
    with engine.connect() as conn:
        return find(conn, LINKS, str(link["tenantId"]), link["id"]) or link


def reconcile(engine: Engine, request, user: User, link_id: str) -> dict:
    """Ask Razorpay what became of a link and record it if paid, once."""
    tenant = user.tenant_id
    with engine.connect() as conn:
        link = find(conn, LINKS, tenant, link_id)
        if not link:
            raise not_found("Payment link not found.")
        if link["branchId"]:
            assert_branch_allowed(conn, user, str(link["branchId"]))
    if link["status"] == "paid":
        return _result(link, "already_recorded", "This payment is already recorded.")
    auth = credentials(engine, tenant)
    snapshot = razorpay.fetch_link(auth, link["providerLinkId"])
    with engine.begin() as conn:
        update(conn, LINKS, dict(link), {"lastCheckedAt": datetime.now()})
    gateway = rules.map_link_status(snapshot["status"])
    if gateway == "paid":
        actor = {"userId": user.id, "userType": user.type, "tenantId": tenant,
                 "namespace": {"ADMIN": "admin", "PATIENT": "patient"}.get(user.type, "tenant")}
        outcome = settle_link_payment(
            engine, request, tenant, link["providerLinkId"],
            {"amountPaidPaise": snapshot["amountPaidPaise"], "paymentId": snapshot["paymentId"]},
            actor)
        fresh = _reload(engine, link)
        if outcome["reason"] == "already_paid":
            return _result(fresh, "already_recorded", "This payment is already recorded.")
        if outcome["status"] == "processed" and "review" not in outcome["reason"]:
            amount = rules.paise_to_rupees(rules.rupees_to_paise(link["amount"]))
            return _result(fresh, "recorded", f"Payment of ₹{amount} recorded as Online.")
        return _result(fresh, "needs_review",
                       "Razorpay shows this link paid, but it could not be applied automatically."
                       " Check the bill or hold before refunding or collecting again.")
    if gateway in ("expired", "cancelled"):
        if link["status"] == "created":
            with engine.begin() as conn:
                update(conn, LINKS, dict(link), {"status": gateway, "updatedBy": user.id})
        return _result(_reload(engine, link), gateway,
                       "The link expired unpaid. Send a new one if the amount is still owed."
                       if gateway == "expired" else "The link was cancelled unpaid.")
    if gateway == "created":
        return _result(_reload(engine, link), "still_open",
                       "Not paid yet. The link is still open.")
    return _result(_reload(engine, link), "needs_review",
                   "Razorpay returned a status this screen does not recognise.")

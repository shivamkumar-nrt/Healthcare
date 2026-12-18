"""Plan choice, payment and activation. Port of the second half of OnboardingService."""

import base64
import hashlib
import hmac
import json
import math
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta
from decimal import ROUND_HALF_UP, Decimal

from sqlalchemy.engine import Engine

from app.core.clock import now_local
from app.common.filters.errors import ApiError, bad_request, not_found, unauthorized
from app.core.subscription_create import create_onboarding_subscription
from app.modules.onboarding.repository import onboarding_repository as repo
from app.modules.onboarding.service import onboarding_registration_service as signup
from app.modules.onboarding.service import onboarding_token_service as tokens
from app.modules.onboarding.entity.onboarding_entity import NO_SELECTION, RAZORPAY, REGISTRATIONS, SESSION_MISSING


def _fixed(value: float) -> Decimal:
    """Number.toFixed(2)."""
    return Decimal(value).quantize(Decimal("0.01"), ROUND_HALF_UP)


def _number(value):
    """A numeric column or computed amount as JavaScript writes it (no trailing .0)."""
    value = float(value)
    return int(value) if value.is_integer() else value


def _js_number(value) -> float:
    if value is None:
        return 0.0
    try:
        return float(value.strip() or 0) if isinstance(value, str) else float(value)
    except (TypeError, ValueError):
        return math.nan


def _registration_of(engine: Engine, tenant_id, signed_in: bool = False) -> dict:
    """A signup token naming no signup is a bad login; a signed-in clinic has a missing record."""
    with engine.connect() as conn:
        row = repo.one(conn, REGISTRATIONS, tenantId=tenant_id)
    if not row:
        raise not_found(SESSION_MISSING) if signed_in else unauthorized(SESSION_MISSING)
    return row


def _tenant(engine: Engine, tenant_id) -> dict | None:
    with engine.connect() as conn:
        return repo.one(conn, "tenants", id=tenant_id)


def _tenant_for_payment(engine: Engine, tenant_id) -> dict:
    tenant = _tenant(engine, tenant_id)
    if not tenant:
        raise unauthorized("Tenant not found for onboarding.")
    if not tenant["planId"]:
        raise bad_request("Select a plan before creating payment.")
    return tenant


def _save(engine: Engine, table: str, row: dict, changes: dict) -> None:
    with engine.begin() as conn:
        repo.save(conn, table, row, changes)


def _save_registration(engine: Engine, registration: dict, changes: dict) -> None:
    _save(engine, REGISTRATIONS, registration, changes)


def _gateway_settings(engine: Engine, tenant_id) -> dict:
    """getOrCreate. Without a clinic NestJS takes the oldest row, whosever it is."""
    from app.core import tenant_bootstrap

    with engine.begin() as conn:
        if tenant_id:
            row = repo.one(conn, "payment_gateway_settings", tenantId=tenant_id)
            if not row:
                tenant_bootstrap.insert_default_payment_gateway_settings(conn, tenant_id)
                row = repo.one(conn, "payment_gateway_settings", tenantId=tenant_id)
            return row
        return repo.oldest_gateway_settings(conn)


def _credentials(engine: Engine, tenant_id) -> tuple[str, str, str]:
    settings = _gateway_settings(engine, tenant_id)
    if not settings["razorpayEnabled"]:
        raise bad_request("Razorpay gateway is disabled.")
    key_id, secret = settings["razorpayPublishableKey"], settings["razorpaySecretKey"]
    if not key_id or not secret:
        raise bad_request("Razorpay keys are not configured.")
    return key_id, secret, settings["defaultCurrency"] or "INR"


# --- status -----------------------------------------------------------------

def status_of(registration: dict, tenant: dict | None) -> dict:
    tenant_status = tenant["status"] if tenant else None
    active = tenant_status == "active"
    tenant_id = tenant["id"] if tenant else registration["tenantId"]
    plan_id = registration["selectedPlanId"]
    return {
        "tenantId": str(tenant_id) if tenant_id else None,
        "tenantSlug": tenant["slug"] if tenant else registration["slug"],
        "tenantStatus": tenant_status,
        "paymentStatus": registration["paymentStatus"],
        "paymentRecoveryStatus": registration["paymentRecoveryStatus"],
        "canRetryPayment": not active and registration["paymentStatus"] in (
            "not_started", "order_created", "failed", "cancelled"),
        "canAccessTenant": active,
        "subscriptionActive": active,
        "orderId": registration["paymentProviderOrderId"],
        "amountPaise": registration["paymentAmountPaise"],
        "currency": registration["selectedCurrency"],
        "failureReason": registration["paymentFailureReason"],
        "paymentMethod": "razorpay" if registration["paymentProviderPaymentId"] else None,
        "selectedPlanId": str(plan_id) if plan_id else None,
        "selectedDurationMonths": registration["selectedDurationMonths"],
    }


def _current_step(registration: dict, tenant: dict | None) -> int:
    if not (registration["emailVerifiedAt"] and registration["tenantId"]
            and registration["userId"]):
        return 2
    if (not registration["selectedPlanId"] or not (tenant and tenant["planId"])
            or tenant["status"] == "pending_plan_selection"):
        return 3
    if tenant["status"] == "active" or registration["paymentStatus"] == "paid":
        return 5
    return 4


def _pricing_ready(registration: dict) -> bool:
    return bool(registration["selectedDurationMonths"]) and all(
        registration[key] not in (None, "") for key in (
            "selectedPricePerMonth", "selectedSubtotalAmount", "selectedTaxAmount",
            "selectedTotalAmount", "selectedCurrency"))


def _selected_plan(engine: Engine, registration: dict) -> dict | None:
    if not (registration["selectedPlanId"] and _pricing_ready(registration)):
        return None
    with engine.connect() as conn:
        plan = repo.one(conn, "plans", id=registration["selectedPlanId"])
    return {
        "planId": str(registration["selectedPlanId"]),
        "name": plan["name"] if plan else "Selected Plan",
        "description": plan["description"] if plan else None,
        "durationMonths": registration["selectedDurationMonths"],
        "pricePerMonth": _number(registration["selectedPricePerMonth"]),
        "subtotalAmount": _number(registration["selectedSubtotalAmount"]),
        "taxAmount": _number(registration["selectedTaxAmount"]),
        "totalAmount": _number(registration["selectedTotalAmount"]),
        "currency": registration["selectedCurrency"],
    }


def _token_tenant(settings, dto: dict) -> str:
    return tokens.verify_token(settings.jwt_secret, dto["onboardingToken"]).get("tenantId")


def resume(engine: Engine, settings, dto: dict) -> dict:
    tenant_id = _token_tenant(settings, dto)
    registration = _registration_of(engine, tenant_id)
    tenant = _tenant(engine, tenant_id)
    payment = status_of(registration, tenant)
    return {
        "tenantId": payment["tenantId"],
        "tenantSlug": payment["tenantSlug"],
        "tenantStatus": payment["tenantStatus"],
        "currentStep": _current_step(registration, tenant),
        "registration": signup.details(registration),
        "selectedPlan": _selected_plan(engine, registration),
        "payment": payment,
    }


def payment_status(engine: Engine, settings, dto: dict) -> dict:
    tenant_id = _token_tenant(settings, dto)
    return status_of(_registration_of(engine, tenant_id), _tenant(engine, tenant_id))


def checkout_state(engine: Engine, settings, dto: dict) -> dict:
    tenant_id = _token_tenant(settings, dto)
    registration = _registration_of(engine, tenant_id)
    tenant = _tenant(engine, tenant_id)
    if registration["paymentStatus"] != "paid":
        fallback = ("checkout_dismissed" if dto["status"] == "cancelled" else "payment_failed")
        _save_registration(engine, registration, {
            "paymentStatus": dto["status"],
            "paymentFailureReason": (dto.get("reason") or "").strip() or fallback,
            "paymentRecoveryStatus": "not_needed",
        })
    return status_of(registration, tenant)


def complete(engine: Engine, settings, dto: dict) -> dict:
    tenant = _tenant_for_payment(engine, _token_tenant(settings, dto))
    return {"activated": tenant["status"] == "active", "tenantId": str(tenant["id"]),
            "tenantSlug": tenant["slug"], "paymentMethod": dto["paymentMethod"].strip()}


# --- plan and order ---------------------------------------------------------

def _resolve_pricing(plan: dict, months) -> dict:
    months = float(months)
    if not months.is_integer() or months < 1:
        raise bad_request("Invalid subscription duration selected.")
    months = int(months)
    option = next(
        (o for o in plan["durationOptions"] or []
         if isinstance(o, dict) and not isinstance(o.get("durationMonths"), str | bool)
         and o.get("durationMonths") == months),
        None,
    )
    if option is None:
        price = float(plan["basePrice"])
    else:
        price = _js_number(option["pricePerMonth"]) if "pricePerMonth" in option else math.nan
    if not math.isfinite(price) or price < 0:
        raise bad_request("Invalid plan price configuration.")
    subtotal = float(_fixed(price * months))
    tax = float(_fixed(subtotal * 0.18))
    return {"durationMonths": months, "pricePerMonth": price, "subtotalAmount": subtotal,
            "taxAmount": tax, "totalAmount": float(_fixed(subtotal + tax))}


def _select_for_tenant(engine: Engine, tenant_id, plan_id: str, months) -> dict:
    with engine.connect() as conn:
        plan = repo.one(conn, "plans", id=plan_id)
    if not plan or not plan["isActive"]:
        raise bad_request("Invalid plan selected.")
    tenant = _tenant(engine, tenant_id)
    if not tenant:
        raise unauthorized("Tenant not found for onboarding.")
    registration = _registration_of(engine, tenant_id)
    pricing = _resolve_pricing(plan, months)
    currency = _gateway_settings(engine, tenant["id"])["defaultCurrency"] or "INR"

    status = tenant["status"] if tenant["status"] == "active" else "pending_payment"
    _save(engine, "tenants", tenant, {"planId": plan["id"], "status": status})
    _save_registration(engine, registration, {
        **NO_SELECTION,
        "selectedPlanId": plan["id"],
        "selectedDurationMonths": pricing["durationMonths"],
        "selectedPricePerMonth": _fixed(pricing["pricePerMonth"]),
        "selectedSubtotalAmount": _fixed(pricing["subtotalAmount"]),
        "selectedTaxAmount": _fixed(pricing["taxAmount"]),
        "selectedTotalAmount": _fixed(pricing["totalAmount"]),
        "selectedCurrency": currency,
        "paymentStatus": "not_started",
        "paymentProviderPaymentId": None,
        "paymentVerifiedAt": None,
        "paymentFailureReason": None,
        "paymentRecoveryStatus": "not_needed",
    })
    return {"tenantId": str(tenant["id"]), "tenantSlug": tenant["slug"],
            "planId": str(plan["id"]), "planName": plan["name"], "status": status,
            "durationMonths": pricing["durationMonths"],
            "totalAmount": _number(pricing["totalAmount"]), "currency": currency}


def select_plan(engine: Engine, settings, dto: dict) -> dict:
    tenant_id = _token_tenant(settings, dto)
    return _select_for_tenant(engine, tenant_id, dto["planId"], dto["durationMonths"])


def _razorpay(url: str, key_id: str, secret: str, body: dict | None, timeout: int):
    """The parsed answer, or None when Razorpay refuses. Network failures raise OSError."""
    headers = {"Authorization": "Basic " + base64.b64encode(f"{key_id}:{secret}".encode()).decode()}
    data = None
    if body is not None:
        headers["Content-Type"] = "application/json"
        data = json.dumps(body).encode()
    request = urllib.request.Request(url, data=data, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return json.load(response)
    except urllib.error.HTTPError:
        return None


def _create_order(engine: Engine, tenant: dict, registration: dict) -> dict:
    if not _pricing_ready(registration):
        raise bad_request("Selected plan pricing is missing. Please select your plan again.")
    if tenant["status"] == "active" or registration["paymentStatus"] == "paid":
        raise bad_request("Tenant subscription is already active.")
    if registration["selectedTotalAmount"] <= 0:
        return _activate_free(engine, tenant, registration)

    key_id, secret, currency = _credentials(engine, tenant["id"])
    order = _razorpay(RAZORPAY, key_id, secret, {
        "amount": math.floor(float(registration["selectedTotalAmount"]) * 100 + 0.5),
        "currency": currency or registration["selectedCurrency"],
        "receipt": f"onb-{str(tenant['id'])[:8]}-{int(time.time() * 1000)}",
        "notes": {"tenantId": str(tenant["id"]), "planId": str(tenant["planId"])},
    }, 300)
    if order is None:
        raise bad_request("Failed to create payment order.")
    if not (isinstance(order, dict) and order.get("id") and order.get("amount")
            and order.get("currency")):
        raise bad_request("Invalid payment order response.")

    _save_registration(engine, registration, {
        "paymentProviderOrderId": order["id"],
        "paymentAmountPaise": order["amount"],
        "selectedCurrency": order["currency"],
        "paymentOrderCreatedAt": tokens.now_ms(),
        "paymentStatus": "order_created",
        "paymentProviderPaymentId": None,
        "paymentVerifiedAt": None,
        "paymentFailureReason": None,
        "paymentRecoveryStatus": "not_needed",
    })
    return {
        "requiresPayment": True, "keyId": key_id, "orderId": order["id"],
        "amount": order["amount"], "currency": order["currency"], "tenantName": tenant["name"],
        "description": f"Subscription for {tenant['name']}",
        "prefill": {
            "name": f"{registration['firstName']} {registration['lastName']}".strip(),
            "email": registration["email"], "contact": registration["phone"],
        },
    }


def create_order(engine: Engine, settings, dto: dict) -> dict:
    tenant_id = _token_tenant(settings, dto)
    if dto.get("planId") and dto.get("durationMonths"):
        _select_for_tenant(engine, tenant_id, dto["planId"], dto["durationMonths"])
    registration = _registration_of(engine, tenant_id)
    return _create_order(engine, _tenant_for_payment(engine, tenant_id), registration)


# --- activation -------------------------------------------------------------

def _add_months(value: datetime, months: int) -> datetime:
    """Date.setMonth: a day past the month's end runs on into the next month."""
    year, month = divmod(value.month - 1 + months, 12)
    first = value.replace(year=value.year + year, month=month + 1, day=1)
    return first + timedelta(days=value.day - 1)


def _activate(engine: Engine, tenant: dict, registration: dict, *, order_id: str,
              payment_id: str, signature: str | None, method: str,
              provider: str = "razorpay") -> dict:
    if not _pricing_ready(registration):
        raise bad_request("Selected plan pricing is missing. Please select your plan again.")
    start = now_local()
    months = registration["selectedDurationMonths"]
    end = _add_months(start, months)
    subscription = create_onboarding_subscription(engine, {
        "tenantId": str(tenant["id"]), "planId": str(tenant["planId"]), "durationMonths": months,
        "pricePerMonth": registration["selectedPricePerMonth"],
        "subtotalAmount": registration["selectedSubtotalAmount"],
        "taxAmount": registration["selectedTaxAmount"],
        "totalAmount": registration["selectedTotalAmount"],
        "currency": registration["selectedCurrency"],
        "startDate": start, "endDate": end, "nextBillingDate": end,
        "paymentProvider": provider, "paymentMethod": method, "gatewayOrderId": order_id,
        "gatewayPaymentId": payment_id, "gatewaySignature": signature,
    })
    _save_registration(engine, registration, {
        "paymentStatus": "paid",
        "paymentProviderPaymentId": payment_id,
        "paymentVerifiedAt": tokens.now_ms(),
        "paymentFailureReason": None,
        "paymentRecoveryStatus": "reconciled" if signature is None else "not_needed",
    })
    if tenant["status"] != "active":
        _save(engine, "tenants", tenant, {"status": "active"})
    paid_by = subscription["paymentMethod"]
    return {"activated": True, "tenantId": str(tenant["id"]), "tenantSlug": tenant["slug"],
            "subscriptionId": subscription["subscriptionId"],
            "paymentMethod": "razorpay" if paid_by is None else paid_by}


def _activate_free(engine: Engine, tenant: dict, registration: dict) -> dict:
    # One reference per clinic: a repeated click lands on the subscription already made.
    reference = f"free_{tenant['id']}"
    result = _activate(engine, tenant, registration, order_id=reference, payment_id=reference,
                       signature="free_plan", method="free_plan", provider="none")
    return {"requiresPayment": False, "activated": True, "tenantId": result["tenantId"],
            "tenantSlug": result["tenantSlug"], "subscriptionId": result["subscriptionId"]}


def _signature(secret: str, message: bytes) -> str:
    return hmac.new(secret.encode(), message, hashlib.sha256).hexdigest()


def _verify_and_activate(engine: Engine, tenant: dict, registration: dict, dto: dict) -> dict:
    order_id = dto["razorpayOrderId"].strip()
    payment_id = dto["razorpayPaymentId"].strip()
    signature = dto["razorpaySignature"].strip()
    if not registration["paymentProviderOrderId"] or not registration["paymentAmountPaise"]:
        raise bad_request("Payment order session is missing. Please try again.")
    if registration["paymentProviderOrderId"] != order_id:
        raise bad_request("Payment order mismatch.")
    _, secret, _ = _credentials(engine, tenant["id"])
    expected = _signature(secret, f"{order_id}|{payment_id}".encode())
    if not hmac.compare_digest(expected.encode(), signature.encode()):
        _save_registration(engine, registration, {
            "paymentStatus": "failed", "paymentFailureReason": "invalid_signature",
            "paymentRecoveryStatus": "not_needed",
        })
        raise bad_request("Invalid payment signature.")
    return _activate(engine, tenant, registration, order_id=order_id, payment_id=payment_id,
                     signature=signature,
                     method=(dto.get("paymentMethod") or "").strip() or "razorpay")


def verify_payment(engine: Engine, settings, dto: dict) -> dict:
    tenant_id = _token_tenant(settings, dto)
    registration = _registration_of(engine, tenant_id)
    return _verify_and_activate(engine, _tenant_for_payment(engine, tenant_id), registration, dto)


# --- the signed-in clinic ---------------------------------------------------

def tenant_status(engine: Engine, tenant_id: str) -> dict:
    registration = _registration_of(engine, tenant_id, signed_in=True)
    return status_of(registration, _tenant_for_payment(engine, tenant_id))


def tenant_create_order(engine: Engine, tenant_id: str, dto: dict) -> dict:
    if dto.get("planId") and dto.get("durationMonths"):
        # A paid or in-verification payment must not lose its plan underneath it.
        current = _registration_of(engine, tenant_id, signed_in=True)
        if not status_of(current, _tenant(engine, tenant_id))["canRetryPayment"]:
            raise bad_request(
                "The plan cannot be changed while a payment is active or being verified.")
        _select_for_tenant(engine, tenant_id, dto["planId"], dto["durationMonths"])
    registration = _registration_of(engine, tenant_id, signed_in=True)
    return _create_order(engine, _tenant_for_payment(engine, tenant_id), registration)


def tenant_verify(engine: Engine, tenant_id: str, dto: dict) -> dict:
    registration = _registration_of(engine, tenant_id, signed_in=True)
    return _verify_and_activate(engine, _tenant_for_payment(engine, tenant_id), registration, dto)


def tenant_reconcile(engine: Engine, tenant_id: str) -> dict:
    registration = _registration_of(engine, tenant_id, signed_in=True)
    tenant = _tenant_for_payment(engine, tenant_id)
    _reconcile(engine, registration, tenant)
    return status_of(registration, tenant)


def _reconcile(engine: Engine, registration: dict, tenant: dict) -> None:
    order_id = registration["paymentProviderOrderId"]
    if not order_id:
        return
    key_id, secret, _ = _credentials(engine, tenant["id"])
    try:
        payments = _razorpay(f"{RAZORPAY}/{urllib.parse.quote(order_id, safe='')}/payments",
                             key_id, secret, None, 5)
    except OSError:
        raise bad_request(
            "Unable to reach payment provider to reconcile payment status right now.") from None
    if payments is None:
        raise bad_request("Failed to reconcile payment status.")
    items = payments.get("items") or []
    if not items:
        if registration["paymentStatus"] == "verification_pending" and tenant["status"] != "active":
            _save(engine, "tenants", tenant, {"status": "payment_review"})
            _save_registration(engine, registration, {"paymentRecoveryStatus": "pending"})
        return
    payment = items[0]
    if payment.get("status") == "captured":
        _activate(engine, tenant, registration, order_id=payment["order_id"],
                  payment_id=payment["id"], signature=None,
                  method=(payment.get("method") or "").strip() or "razorpay")
    elif payment.get("status") == "authorized":
        _mark(engine, registration, tenant, "payment.authorized", payment["id"])
    elif payment.get("status") == "failed":
        _mark(engine, registration, tenant, "payment.failed", payment["id"])


def _mark(engine: Engine, registration: dict, tenant: dict, event: str, payment_id) -> None:
    """A payment that is authorised but not captured yet, or one that failed."""
    if event == "payment.authorized":
        changes = {"paymentStatus": "verification_pending", "paymentRecoveryStatus": "pending",
                   "paymentFailureReason": None}
        status = "payment_review"
    else:
        changes = {"paymentStatus": "failed", "paymentFailureReason": "payment_failed",
                   "paymentRecoveryStatus": "not_needed"}
        status = "pending_payment"
    if tenant["status"] != "active":
        _save(engine, "tenants", tenant, {"status": status})
    _save_registration(engine, registration, {**changes, "paymentProviderPaymentId": payment_id})


# --- webhook ----------------------------------------------------------------

def _get(value, key: str):
    return value.get(key) if isinstance(value, dict) else None


def _trimmed(value) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        raise ApiError(500, "Internal server error")  # NestJS: `.trim` is not a function
    return value.strip()


def webhook(engine: Engine, raw_body: str, signature: str | None, tenant_slug: str) -> dict:
    slug = tenant_slug.strip().lower()
    scope = None
    if slug and slug != "admin":
        with engine.connect() as conn:
            scope = repo.one(conn, "tenants", slug=slug)
        if not scope:
            raise bad_request("Resolved webhook tenant was not found.")
    settings = _gateway_settings(engine, scope["id"] if scope else None)
    if not settings["razorpayEnabled"]:
        raise bad_request("Razorpay gateway is disabled.")
    if not settings["razorpayWebhookSecret"]:
        raise bad_request("Razorpay webhook secret is not configured.")
    expected = _signature(settings["razorpayWebhookSecret"], raw_body.encode())
    if not signature or not hmac.compare_digest(expected.encode(), signature.strip().encode()):
        raise bad_request("Invalid Razorpay webhook signature.")

    payload = json.loads(raw_body)
    received = {"received": True}
    payment = _get(_get(_get(payload, "payload"), "payment"), "entity")
    order_id = _trimmed(_get(payment, "order_id"))
    if not order_id:
        return received
    with engine.connect() as conn:
        registration = repo.one(conn, REGISTRATIONS, paymentProviderOrderId=order_id)
    if not registration or not registration["tenantId"]:
        return received
    if scope and str(registration["tenantId"]) != str(scope["id"]):
        raise bad_request("Webhook tenant mismatch.")

    tenant = _tenant_for_payment(engine, registration["tenantId"])
    payment_id = _trimmed(_get(payment, "id"))
    event = _get(payload, "event")
    if event in ("payment.captured", "order.paid"):
        if payment_id:
            _activate(engine, tenant, registration, order_id=order_id, payment_id=payment_id,
                      signature=None, method=_trimmed(_get(payment, "method")) or "razorpay")
    elif event in ("payment.authorized", "payment.failed"):
        _mark(engine, registration, tenant, event, payment_id)
    return received

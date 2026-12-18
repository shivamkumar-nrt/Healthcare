"""Onboarding controller: HTTP routes only. Logic lives in the service_* files."""

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.core.dto import check
from app.common.filters.errors import unauthorized
from app.common.guards.auth import User
from app.common.guards.permission_guard import require_permission
from app.common.guards.route_throttle import throttled
from app.common.guards.tenancy import resolve_subdomain
from app.common.guards.throttle import enforce_throttle
from app.common.interceptors.response import success
from app.common.pipes.validation import read_json
from app.modules.onboarding.service import onboarding_payments_service as payments
from app.modules.onboarding.service import onboarding_registration_service as registration
from app.modules.onboarding.dto.onboarding_dto import (
    CHECKOUT_STATE,
    COMPLETE,
    CREATE_ORDER,
    INITIATE,
    PAYMENT,
    SELECT_PLAN,
    TENANT_ORDER,
    TOKEN,
    VERIFICATION,
    VERIFY_EMAIL,
    VERIFY_PAYMENT,
)

router = APIRouter(prefix="/api/v1/onboarding", tags=["onboarding"])

_ORDER_MESSAGES = ("Payment order created successfully", "Free plan activated")


def _public(path: str, fields: dict, action, message, limit: int | None = None):
    """A signup step: validate, run, wrap. `message` may depend on the result."""
    limiter = enforce_throttle if limit is None else throttled(limit, 900)

    async def endpoint(request: Request):
        dto = check(await read_json(request), fields)
        state = request.app.state
        data = await run_in_threadpool(action, state.engine, state.settings, dto)
        return success(data, message(data) if callable(message) else message)

    router.add_api_route(path, endpoint, methods=["POST"], dependencies=[Depends(limiter)],
                         name=action.__name__)


_public("/register/initiate", INITIATE, registration.initiate,
        "Onboarding registration initiated", 10)
_public("/register/resend-code", VERIFICATION, registration.resend_code,
        "Verification code sent", 10)
_public("/register/session", VERIFICATION, registration.session,
        "Onboarding registration session retrieved successfully", 60)
_public("/register/verify-email", VERIFY_EMAIL, registration.verify_email,
        "Email verified successfully", 20)
_public("/resume", TOKEN, payments.resume, "Onboarding state retrieved successfully")
_public("/select-plan", SELECT_PLAN, payments.select_plan, "Plan selected successfully")
_public("/payment/complete", COMPLETE, payments.complete,
        lambda data: "Payment completed and account activated" if data["activated"]
        else "Payment not confirmed yet; the account is not active")
_public("/payment/create-order", CREATE_ORDER, payments.create_order,
        lambda data: _ORDER_MESSAGES[0] if data["requiresPayment"] else _ORDER_MESSAGES[1])
_public("/payment/status", TOKEN, payments.payment_status,
        "Payment status retrieved successfully")
_public("/payment/checkout-state", CHECKOUT_STATE, payments.checkout_state,
        "Checkout state recorded successfully")
_public("/payment/verify", VERIFY_PAYMENT, payments.verify_payment,
        "Payment verified and account activated")


@router.post("/payment/webhook/razorpay", dependencies=[Depends(enforce_throttle)])
async def razorpay_webhook(request: Request):
    await read_json(request)  # a body that is not JSON is refused before the signature
    raw = (await request.body()).decode("utf-8", "replace") or "{}"
    slug = resolve_subdomain(request, request.app.state.settings.root_domains) or "admin"
    data = await run_in_threadpool(
        payments.webhook, request.app.state.engine, raw,
        request.headers.get("x-razorpay-signature"), slug)
    return success(data, "Webhook processed successfully")


def _tenant_of(user: User) -> str:
    if not user.tenant_id:
        raise unauthorized("Authenticated tenant not found")
    return str(user.tenant_id)


@router.get("/payment/session/status")
def session_status(request: Request,
                   user: User = Depends(require_permission("tenant:onboarding:read"))):
    data = payments.tenant_status(request.app.state.engine, _tenant_of(user))
    return success(data, "Payment status retrieved successfully")


UPDATE = require_permission("tenant:onboarding:update")


@router.post("/payment/session/create-order")
async def session_create_order(request: Request, user: User = Depends(UPDATE)):
    dto = check(await read_json(request), TENANT_ORDER)
    data = await run_in_threadpool(
        payments.tenant_create_order, request.app.state.engine, _tenant_of(user), dto)
    return success(data, _ORDER_MESSAGES[0] if data["requiresPayment"] else _ORDER_MESSAGES[1])


@router.post("/payment/session/verify")
async def session_verify(request: Request, user: User = Depends(UPDATE)):
    dto = check(await read_json(request), PAYMENT)
    data = await run_in_threadpool(
        payments.tenant_verify, request.app.state.engine, _tenant_of(user), dto)
    return success(data, "Payment verified and account activated")


@router.post("/payment/session/reconcile")
def session_reconcile(request: Request, user: User = Depends(UPDATE)):
    data = payments.tenant_reconcile(request.app.state.engine, _tenant_of(user))
    return success(data, "Payment status reconciled successfully")

"""PharmacyGatewayWebhookController (HTTP routes only): Razorpay's webhook, which has no JWT.

What stands in for the guards: the tenant is read only from the notes we wrote on the link,
the HMAC-SHA256 signature must verify over the raw body against that tenant's own secret,
the link must be one that tenant created, and each event id is processed once.
"""

import json

from fastapi import APIRouter, Depends, Request
from starlette.concurrency import run_in_threadpool

from app.common.filters.errors import ApiError
from app.core.pharmacy_http import ok
from app.common.guards.route_throttle import throttled
from app.modules.pharmacy_gateway_webhook.service import pharmacy_gateway_webhook_service as service

router = APIRouter(prefix="/api/v1/pharmacy/public/payments", tags=["pharmacy"],
                   dependencies=[Depends(throttled(120, 60))])


async def raw_body(request: Request) -> bytes | None:
    """What Fastify's rawBody holds: set for JSON and form bodies, not for text/plain."""
    declared = request.headers.get("content-type")
    body = await request.body()
    mime = (declared or "").split(";")[0].strip().lower()
    if mime == "application/json":
        if not body:
            raise ApiError(400, "Body cannot be empty when content-type is set to"
                                " 'application/json'")
        try:
            json.loads(body)
        except ValueError:
            raise ApiError(400, "Body is not valid JSON but content-type is set to"
                                " 'application/json'") from None
        return body
    if mime == "application/x-www-form-urlencoded":
        return body
    if mime == "text/plain" or (not body and not declared):
        return None
    raise ApiError(415, f"Unsupported Media Type: {declared if declared else 'undefined'}")


@router.post("/razorpay/webhook")
async def razorpay_webhook(request: Request):
    raw = await raw_body(request)
    data = await run_in_threadpool(
        service.handle_webhook, request.app.state.engine, raw,
        request.headers.get("x-razorpay-signature"),
        request.headers.get("x-razorpay-event-id"))
    return ok(data, "Webhook received")

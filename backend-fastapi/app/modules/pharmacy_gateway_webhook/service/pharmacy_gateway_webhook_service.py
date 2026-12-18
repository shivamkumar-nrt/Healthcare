"""Razorpay webhook business logic: delegates to the pharmacy gateway service, which holds the
signature check, the tenant lookup and the once-per-event rule."""

from sqlalchemy.engine import Engine

from app.modules.pharmacy_gateway.service import pharmacy_gateway_service as gateway


def handle_webhook(engine: Engine, raw: bytes | None, signature: str | None,
                   event_id: str | None) -> dict:
    return gateway.handle_webhook(engine, gateway.SystemRequest, raw, signature, event_id)

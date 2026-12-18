"""Pharmacy gateway webhook module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_gateway_webhook.controller.pharmacy_gateway_webhook_controller import router

__all__ = ["router"]

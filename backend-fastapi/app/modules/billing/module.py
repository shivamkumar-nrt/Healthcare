"""Billing module wiring. The app loader serves `router` from here."""

from app.modules.billing.controller.billing_controller import router

__all__ = ["router"]

"""Pharmacy POS billing module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_pos_billing.controller.pharmacy_pos_billing_controller import router

__all__ = ["router"]

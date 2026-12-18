"""Pharmacy shipping module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_shipping.controller.pharmacy_shipping_controller import router

__all__ = ["router"]

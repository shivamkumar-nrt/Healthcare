"""Pharmacy loyalty module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_loyalty.controller.pharmacy_loyalty_controller import router

__all__ = ["router"]

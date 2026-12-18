"""Pharmacy stock takes module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_core_stocktakes.controller.pharmacy_core_stocktakes_controller import router

__all__ = ["router"]

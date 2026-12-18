"""Pharmacy revenue-share module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_core2_revenue.controller.pharmacy_core2_revenue_controller import router

__all__ = ["router"]

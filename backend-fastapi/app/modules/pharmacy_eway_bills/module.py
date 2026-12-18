"""Pharmacy e-way bills module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_eway_bills.controller.pharmacy_eway_bills_controller import router

__all__ = ["router"]

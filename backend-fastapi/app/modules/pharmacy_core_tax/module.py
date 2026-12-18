"""Pharmacy tax module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_core_tax.controller.pharmacy_core_tax_controller import router

__all__ = ["router"]

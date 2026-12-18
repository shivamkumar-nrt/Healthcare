"""Suppliers module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_core2_suppliers.controller.pharmacy_core2_suppliers_controller import router

__all__ = ["router"]

"""Pharmacy core medicines module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_core_medicines.controller.pharmacy_core_medicines_controller import router

__all__ = ["router"]

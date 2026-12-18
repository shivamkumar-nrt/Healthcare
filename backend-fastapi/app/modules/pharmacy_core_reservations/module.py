"""Pharmacy reservations module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_core_reservations.controller.pharmacy_core_reservations_controller import router

__all__ = ["router"]

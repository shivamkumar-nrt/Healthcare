"""Payables module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_core2_payables.controller.pharmacy_core2_payables_controller import router

__all__ = ["router"]

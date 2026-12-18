"""Pharmacy reconciliation module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_reconciliation.controller.pharmacy_reconciliation_controller import router

__all__ = ["router"]

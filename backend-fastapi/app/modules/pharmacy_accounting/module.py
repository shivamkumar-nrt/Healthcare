"""Pharmacy accounting module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_accounting.controller.pharmacy_accounting_controller import router

__all__ = ["router"]

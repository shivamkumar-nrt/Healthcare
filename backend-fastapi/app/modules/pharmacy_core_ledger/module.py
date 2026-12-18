"""Ledger-seal module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_core_ledger.controller.pharmacy_core_ledger_controller import router

__all__ = ["router"]

"""Pharmacy worklists module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_worklists.controller.pharmacy_worklists_controller import router

__all__ = ["router"]

"""Pharmacy management module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_management.controller.pharmacy_management_controller import router

__all__ = ["router"]

"""Pharmacy admin module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_admin.controller.pharmacy_admin_controller import router

__all__ = ["router"]

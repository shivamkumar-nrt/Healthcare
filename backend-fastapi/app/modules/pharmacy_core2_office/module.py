"""Pharmacy office module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_core2_office.controller.pharmacy_core2_office_controller import router

__all__ = ["router"]

"""Pharmacy vials module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_core_vials.controller.pharmacy_core_vials_controller import router

__all__ = ["router"]

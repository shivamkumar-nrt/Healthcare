"""Pharmacy locations module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_core2_locations.controller.pharmacy_core2_locations_controller import router

__all__ = ["router"]

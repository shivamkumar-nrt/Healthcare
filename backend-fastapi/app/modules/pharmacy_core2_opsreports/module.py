"""Pharmacy ops reports module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_core2_opsreports.controller.pharmacy_core2_opsreports_controller import router

__all__ = ["router"]

"""Pharmacy appearance module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_appearance.controller.pharmacy_appearance_controller import router

__all__ = ["router"]

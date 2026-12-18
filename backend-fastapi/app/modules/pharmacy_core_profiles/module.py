"""Pharmacy core profiles module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_core_profiles.controller.pharmacy_core_profiles_controller import router

__all__ = ["router"]

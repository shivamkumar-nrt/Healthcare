"""Pharmacy substitutions module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_core2_substitutions.controller.pharmacy_core2_substitutions_controller import router

__all__ = ["router"]

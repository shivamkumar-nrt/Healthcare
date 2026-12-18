"""Onboarding module wiring. The app loader serves `router` from here."""

from app.modules.onboarding.controller.onboarding_controller import router

__all__ = ["router"]

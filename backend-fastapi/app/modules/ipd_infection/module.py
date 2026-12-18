"""Infection control module wiring. The app loader serves `router` from here."""

from app.modules.ipd_infection.controller.ipd_infection_controller import router

__all__ = ["router"]

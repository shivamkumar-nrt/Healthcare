"""Nurse roster module wiring. The app loader serves `router` from here."""

from app.modules.ipd_roster.controller.ipd_roster_controller import router

__all__ = ["router"]

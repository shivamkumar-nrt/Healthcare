"""Schedules module wiring. The app loader serves `router` from here."""

from app.modules.schedules.controller.schedules_controller import router

__all__ = ["router"]

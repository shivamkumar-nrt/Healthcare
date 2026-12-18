"""Clinic holidays module wiring. The app loader serves `router` from here."""

from app.modules.clinic_holidays.controller.clinic_holidays_controller import router

__all__ = ["router"]

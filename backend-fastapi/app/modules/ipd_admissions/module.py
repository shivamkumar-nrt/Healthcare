"""Admissions module wiring. The app loader serves `router` from here."""

from app.modules.ipd_admissions.controller.ipd_admissions_controller import router

__all__ = ["router"]

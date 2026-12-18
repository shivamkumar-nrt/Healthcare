"""Patients module wiring. The app loader serves `router` from here."""

from app.modules.patients.controller.patients_controller import router

__all__ = ["router"]

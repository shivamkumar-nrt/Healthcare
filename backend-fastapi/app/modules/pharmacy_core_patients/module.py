"""Pharmacy core patients module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_core_patients.controller.pharmacy_core_patients_controller import router

__all__ = ["router"]

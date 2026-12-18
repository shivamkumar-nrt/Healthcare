"""Pharmacy compliance module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_core_compliance.controller.pharmacy_core_compliance_controller import router

__all__ = ["router"]

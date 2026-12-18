"""Pharmacy automation module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_automation.controller.pharmacy_automation_controller import router

__all__ = ["router"]

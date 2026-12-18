"""Pharmacy reports module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_core2_reports.controller.pharmacy_core2_reports_controller import router

__all__ = ["router"]

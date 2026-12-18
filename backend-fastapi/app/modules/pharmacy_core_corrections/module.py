"""Pharmacy batch-corrections module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_core_corrections.controller.pharmacy_core_corrections_controller import router

__all__ = ["router"]

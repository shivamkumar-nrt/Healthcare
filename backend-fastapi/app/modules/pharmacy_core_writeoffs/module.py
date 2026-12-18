"""Pharmacy write-offs module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_core_writeoffs.controller.pharmacy_core_writeoffs_controller import router

__all__ = ["router"]

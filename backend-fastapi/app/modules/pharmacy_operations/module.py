"""Pharmacy operations module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_operations.controller.pharmacy_operations_controller import router

__all__ = ["router"]

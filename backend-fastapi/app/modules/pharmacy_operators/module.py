"""Pharmacy operators module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_operators.controller.pharmacy_operators_controller import router

__all__ = ["router"]

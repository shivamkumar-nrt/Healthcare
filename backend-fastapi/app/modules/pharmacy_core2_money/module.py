"""Pharmacy wallet module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_core2_money.controller.pharmacy_core2_money_controller import router

__all__ = ["router"]

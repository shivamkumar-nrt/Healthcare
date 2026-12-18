"""Pharmacy money module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_pos_money.controller.pharmacy_pos_money_controller import router

__all__ = ["router"]

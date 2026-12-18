"""Pharmacy internal supply module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_stock_supply.controller.pharmacy_stock_supply_controller import router

__all__ = ["router"]

"""Pharmacy stock module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_orders_stock.controller.pharmacy_orders_stock_controller import router

__all__ = ["router"]

"""Pharmacy storage stock module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_storage_stock.controller.pharmacy_storage_stock_controller import router

__all__ = ["router"]

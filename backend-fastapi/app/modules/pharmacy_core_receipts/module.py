"""Pharmacy goods-receipts module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_core_receipts.controller.pharmacy_core_receipts_controller import router

__all__ = ["router"]

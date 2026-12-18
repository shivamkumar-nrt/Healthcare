"""Pharmacy purchase orders module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_orders_purchase.controller.pharmacy_orders_purchase_controller import router

__all__ = ["router"]

"""Pharmacy storefront module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_storefront.controller.pharmacy_storefront_controller import router

__all__ = ["router"]

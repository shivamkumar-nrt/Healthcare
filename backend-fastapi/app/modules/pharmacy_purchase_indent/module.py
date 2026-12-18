"""Pharmacy purchase indent module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_purchase_indent.controller.pharmacy_purchase_indent_controller import router

__all__ = ["router"]

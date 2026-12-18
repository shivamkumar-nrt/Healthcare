"""Pharmacy POS invoice module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_pos_invoice.controller.pharmacy_pos_invoice_controller import router

__all__ = ["router"]

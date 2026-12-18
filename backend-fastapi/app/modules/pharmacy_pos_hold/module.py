"""Pharmacy POS hold module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_pos_hold.controller.pharmacy_pos_hold_controller import router

__all__ = ["router"]

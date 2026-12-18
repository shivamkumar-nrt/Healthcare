"""Pharmacy credit-note module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_pos_returns.controller.pharmacy_pos_returns_controller import router

__all__ = ["router"]

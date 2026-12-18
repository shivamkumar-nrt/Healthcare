"""Pharmacy auto-posting module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_pos_autopost.controller.pharmacy_pos_autopost_controller import router

__all__ = ["router"]

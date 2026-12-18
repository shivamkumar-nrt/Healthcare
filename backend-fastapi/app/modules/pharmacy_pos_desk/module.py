"""Pharmacy POS desk module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_pos_desk.controller.pharmacy_pos_desk_controller import router

__all__ = ["router"]

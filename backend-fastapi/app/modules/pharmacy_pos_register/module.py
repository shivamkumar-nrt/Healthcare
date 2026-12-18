"""POS register module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_pos_register.controller.pharmacy_pos_register_controller import router

__all__ = ["router"]

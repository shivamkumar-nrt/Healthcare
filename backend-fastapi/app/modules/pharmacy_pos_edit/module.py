"""POS edit module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_pos_edit.controller.pharmacy_pos_edit_controller import router

__all__ = ["router"]

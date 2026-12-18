"""Credit notes module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_core_credit_notes.controller.pharmacy_core_credit_notes_controller import router

__all__ = ["router"]

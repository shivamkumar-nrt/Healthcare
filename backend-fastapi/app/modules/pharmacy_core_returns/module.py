"""Purchase returns module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_core_returns.controller.pharmacy_core_returns_controller import router

__all__ = ["router"]

"""Department-stores module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_core_stores.controller.pharmacy_core_stores_controller import router

__all__ = ["router"]

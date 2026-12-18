"""Storage-location module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_core_storage.controller.pharmacy_core_storage_controller import router

__all__ = ["router"]

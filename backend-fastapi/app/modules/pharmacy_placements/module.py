"""Medicine placements module wiring. The app loader serves `router` from here."""

from app.modules.pharmacy_placements.controller.pharmacy_placements_controller import router

__all__ = ["router"]

"""Blood bank components module wiring. The app loader serves `router` from here."""

from app.modules.blood_bank_components.controller.blood_bank_components_controller import router

__all__ = ["router"]

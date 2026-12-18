"""Blood bank lookups module wiring. The app loader serves `router` from here."""

from app.modules.blood_bank_lookups.controller.blood_bank_lookups_controller import router

__all__ = ["router"]

"""Blood bank units module wiring. The app loader serves `router` from here."""

from app.modules.blood_bank_units.controller.blood_bank_units_controller import router

__all__ = ["router"]

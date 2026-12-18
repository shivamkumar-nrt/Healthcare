"""Blood bank facilities module wiring. The app loader serves `router` from here."""

from app.modules.blood_bank_banks.controller.blood_bank_banks_controller import router

__all__ = ["router"]

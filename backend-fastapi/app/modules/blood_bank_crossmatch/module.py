"""Blood bank cross match module wiring. The app loader serves `router` from here."""

from app.modules.blood_bank_crossmatch.controller.blood_bank_crossmatch_controller import router

__all__ = ["router"]

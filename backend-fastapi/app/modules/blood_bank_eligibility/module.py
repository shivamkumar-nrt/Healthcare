"""Blood bank eligibility module wiring. The app loader serves `router` from here."""

from app.modules.blood_bank_eligibility.controller.blood_bank_eligibility_controller import router

__all__ = ["router"]

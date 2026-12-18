"""Blood Bank Donors module wiring. The app loader serves `router` from here."""

from app.modules.blood_bank_donors.controller.blood_bank_donors_controller import router

__all__ = ["router"]

"""Blood Bank Wastage module wiring. The app loader serves `router` from here."""

from app.modules.blood_bank_wastage.controller.blood_bank_wastage_controller import router

__all__ = ["router"]

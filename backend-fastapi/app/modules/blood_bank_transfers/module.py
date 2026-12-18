"""Blood bank transfers module wiring. The app loader serves `router` from here."""

from app.modules.blood_bank_transfers.controller.blood_bank_transfers_controller import router

__all__ = ["router"]

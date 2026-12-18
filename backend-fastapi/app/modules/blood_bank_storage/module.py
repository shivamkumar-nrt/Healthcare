"""Blood Bank Storage module wiring. The app loader serves `router` from here."""

from app.modules.blood_bank_storage.controller.blood_bank_storage_controller import router

__all__ = ["router"]

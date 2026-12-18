"""Blood bank expiry module wiring. The app loader serves `router` from here."""

from app.modules.blood_bank_expiry.controller.blood_bank_expiry_controller import router

__all__ = ["router"]

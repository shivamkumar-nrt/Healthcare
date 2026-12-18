"""Blood bank reservations module wiring. The app loader serves `router` from here."""

from app.modules.blood_bank_reservations.controller.blood_bank_reservations_controller import router

__all__ = ["router"]

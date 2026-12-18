"""Blood bank screenings module wiring. The app loader serves `router` from here."""

from app.modules.blood_bank_screenings.controller.blood_bank_screenings_controller import router

__all__ = ["router"]

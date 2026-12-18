"""Blood bank testing module wiring. The app loader serves `router` from here."""

from app.modules.blood_bank_testing.controller.blood_bank_testing_controller import router

__all__ = ["router"]

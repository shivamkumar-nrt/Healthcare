"""Blood bank transfusions module wiring. The app loader serves `router` from here."""

from app.modules.blood_bank_transfusions.controller.blood_bank_transfusions_controller import router

__all__ = ["router"]

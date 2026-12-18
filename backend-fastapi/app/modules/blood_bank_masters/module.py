"""Blood-bank masters module wiring. The app loader serves `router` from here."""

from app.modules.blood_bank_masters.controller.blood_bank_masters_controller import router

__all__ = ["router"]

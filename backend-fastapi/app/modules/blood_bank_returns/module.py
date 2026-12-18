"""Blood bank returns module wiring. The app loader serves `router` from here."""

from app.modules.blood_bank_returns.controller.blood_bank_returns_controller import router

__all__ = ["router"]

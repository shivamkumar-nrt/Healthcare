"""Blood bank reactions module wiring. The app loader serves `router` from here."""

from app.modules.blood_bank_reactions.controller.blood_bank_reactions_controller import router

__all__ = ["router"]

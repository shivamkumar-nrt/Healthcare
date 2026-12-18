"""Blood bank collections module wiring. The app loader serves `router` from here."""

from app.modules.blood_bank_collections.controller.blood_bank_collections_controller import router

__all__ = ["router"]

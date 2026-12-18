"""Blood bank disposal module wiring. The app loader serves `router` from here."""

from app.modules.blood_bank_disposal.controller.blood_bank_disposal_controller import router

__all__ = ["router"]

"""Blood Bank Traceability module wiring. The app loader serves `router` from here."""

from app.modules.blood_bank_traceability.controller.blood_bank_traceability_controller import router

__all__ = ["router"]

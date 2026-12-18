"""Insurance claims module wiring. The app loader serves `router` from here."""

from app.modules.insurance_claims.controller.insurance_claims_controller import router

__all__ = ["router"]

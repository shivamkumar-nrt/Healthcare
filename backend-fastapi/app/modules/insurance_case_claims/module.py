"""Insurance claims desk module wiring. The app loader serves `router` from here."""

from app.modules.insurance_case_claims.controller.insurance_case_claims_controller import router

__all__ = ["router"]

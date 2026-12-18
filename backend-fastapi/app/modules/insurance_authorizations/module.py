"""Insurance authorizations module wiring. The app loader serves `router` from here."""

from app.modules.insurance_authorizations.controller.insurance_authorizations_controller import router

__all__ = ["router"]

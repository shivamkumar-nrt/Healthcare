"""Insurance settlements module wiring. The app loader serves `router` from here."""

from app.modules.insurance_settlements.controller.insurance_settlements_controller import router

__all__ = ["router"]

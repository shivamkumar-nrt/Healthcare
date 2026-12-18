"""Insurance masters module wiring. The app loader serves `router` from here."""

from app.modules.insurance_masters.controller.insurance_masters_controller import router

__all__ = ["router"]

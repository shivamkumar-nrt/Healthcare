"""IPD discharge module wiring. The app loader serves `router` from here."""

from app.modules.ipd_discharge.controller.ipd_discharge_controller import router

__all__ = ["router"]

"""IPD insurance module wiring. The app loader serves `router` from here."""

from app.modules.ipd_insurance.controller.ipd_insurance_controller import router

__all__ = ["router"]

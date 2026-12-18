"""IPD beds module wiring. The app loader serves `router` from here."""

from app.modules.ipd_beds.controller.ipd_beds_controller import router

__all__ = ["router"]

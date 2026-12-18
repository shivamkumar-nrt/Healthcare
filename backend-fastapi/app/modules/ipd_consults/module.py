"""IPD consults module wiring. The app loader serves `router` from here."""

from app.modules.ipd_consults.controller.ipd_consults_controller import router

__all__ = ["router"]

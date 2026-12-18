"""IPD OT recovery module wiring. The app loader serves `router` from here."""

from app.modules.ipd_ot_recovery.controller.ipd_ot_recovery_controller import router

__all__ = ["router"]

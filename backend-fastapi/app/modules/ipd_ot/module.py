"""Theatre cases module wiring. The app loader serves `router` from here."""

from app.modules.ipd_ot.controller.ipd_ot_controller import router

__all__ = ["router"]

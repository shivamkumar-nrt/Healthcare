"""Corporate sponsors module wiring. The app loader serves `router` from here."""

from app.modules.ipd_corporate.controller.ipd_corporate_controller import router

__all__ = ["router"]

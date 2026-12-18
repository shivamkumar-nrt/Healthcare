"""Diet module wiring. The app loader serves `router` from here."""

from app.modules.ipd_diet.controller.ipd_diet_controller import router

__all__ = ["router"]

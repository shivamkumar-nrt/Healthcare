"""Plans module wiring. The app loader serves `router` from here."""

from app.modules.plans.controller.plans_controller import router

__all__ = ["router"]

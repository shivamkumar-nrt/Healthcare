"""Lab module wiring. The app loader serves `router` from here."""

from app.modules.lab.controller.lab_controller import router

__all__ = ["router"]

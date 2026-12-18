"""Call center module wiring. The app loader serves `router` from here."""

from app.modules.call_center.controller.call_center_controller import router

__all__ = ["router"]

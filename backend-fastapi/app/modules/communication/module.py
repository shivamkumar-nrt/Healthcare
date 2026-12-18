"""Communication module wiring. The app loader serves `router` from here."""

from app.modules.communication.controller.communication_controller import router

__all__ = ["router"]

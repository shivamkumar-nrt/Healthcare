"""App (API root) module wiring. The app loader serves `router` from here."""

from app.modules.app.controller.app_controller import router

__all__ = ["router"]

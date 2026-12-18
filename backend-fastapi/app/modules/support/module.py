"""Support module wiring. The app loader serves `router` from here."""

from app.modules.support.controller.support_controller import router

__all__ = ["router"]
